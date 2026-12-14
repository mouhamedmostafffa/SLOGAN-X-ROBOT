/* =====================================================
   SLOGAN X - Rover Control
   الأوامر اللي بتتبعت للأردوينو (robot_car_slogan_x.ino):
     F B L R S   حركة          0-9  السرعة
     X Y Z       المودات        W U  اتبعني / رادار
     Q q         السيرفو يمسح / ثابت
     A a         الإنذار شغال / مقفول
     V v         الكلاكس
   ===================================================== */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------------- الجسر مع الأندرويد (أو وضع تجريبي في المتصفح) ---------------- */

  var isDemo = (typeof window.Android === 'undefined');

  function createDemoBridge() {
    return {
      hasBluetooth: function () { return true; },
      hasPermission: function () { return true; },
      requestPermission: function () { setTimeout(function () { window.onPermission && window.onPermission(true); }, 50); },
      isEnabled: function () { return true; },
      enableBluetooth: function () { setTimeout(function () { window.onBluetoothState && window.onBluetoothState(true); }, 50); },
      getDevices: function () {
        return JSON.stringify([
          { name: 'HC-05', address: '98:D3:31:FD:12:AB' },
          { name: 'Galaxy Buds', address: '24:EE:9A:41:C0:7D' },
          { name: 'JBL Flip 5', address: 'F4:5C:89:0A:93:11' }
        ]);
      },
      connect: function (a) {
        setTimeout(function () { window.onConnected && window.onConnected(a.indexOf('98:D3') === 0 ? 'HC-05' : 'Demo'); }, 1400);
      },
      disconnect: function () {},
      send: function (s) { try { console.log('TX', s); } catch (e) {} },
      isConnected: function () { return true; },
      haptic: function () {},
      exitApp: function () {}
    };
  }

  var B = isDemo ? createDemoBridge() : window.Android;

  /* ---------------- الحالة ---------------- */

  var S = {
    screen: 'splash',
    mode: 'X',
    speed: 5,
    servo: false,
    alarm: true,
    connected: false,
    name: ''
  };

  var MODES = {
    X: { name: 'MANUAL',    desc: 'Drive with the pads',          char: 'X' },
    Y: { name: 'MAZE', desc: 'Looks around, picks the open way', char: 'Y' },
    Z: { name: 'LINE',      desc: 'Follows the black line',        char: 'Z' },
    W: { name: 'FOLLOW ME', desc: 'Keeps 20 cm from your hand',    char: 'W' },
    U: { name: 'RADAR',     desc: 'Parking radar · manual drive',  char: 'U' }
  };

  /* ---------------- أدوات ---------------- */

  function haptic(ms) { try { B.haptic(ms || 12); } catch (e) {} }

  function store(key, val) { try { localStorage.setItem(key, val); } catch (e) {} }
  function load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }

  var toastTimer = null;
  function toast(msg, kind) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 2400);
  }

  function show(name) {
    S.screen = name;
    $$('.screen').forEach(function (s) { s.classList.toggle('active', s.id === name); });
  }

  /* ---------------- الإرسال ---------------- */

  var txEl = $('#tx');
  function tx(c) {
    if (!S.connected) return;
    try { B.send(c); } catch (e) {}
    if (txEl) txEl.textContent = 'TX ▸ ' + c;
  }

  /* ---------------- شاشة الاتصال ---------------- */

  var listEl = $('#deviceList');
  var hintEl = $('#hint');

  function setHint(text, isErr) {
    hintEl.textContent = text || '';
    hintEl.className = 'hint ar' + (isErr ? ' err' : '');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function renderDevices(devs) {
    var last = load('lastDevice');
    devs.sort(function (a, b) {
      var sa = (a.address === last ? 2 : 0) + (/hc|slogan|rover|car/i.test(a.name) ? 1 : 0);
      var sb = (b.address === last ? 2 : 0) + (/hc|slogan|rover|car/i.test(b.name) ? 1 : 0);
      return sb - sa;
    });

    listEl.innerHTML = '';
    devs.forEach(function (d, i) {
      var isHc = /hc|slogan|rover|car/i.test(d.name);
      var el = document.createElement('button');
      el.className = 'dev glass' + (isHc ? ' hc' : '');
      el.style.setProperty('--n', i);
      el.innerHTML =
        '<span class="ic"><svg><use href="#i-bt"/></svg></span>' +
        '<span class="tx"><span class="nm">' + escapeHtml(d.name) + '</span>' +
        '<span class="ad">' + escapeHtml(d.address) + '</span></span>' +
        (d.address === last ? '<span class="badge">LAST USED</span>' : '') +
        '<span class="go"><svg><use href="#i-chev"/></svg></span>';
      el.addEventListener('click', function () { haptic(15); connectTo(d); });
      listEl.appendChild(el);
    });
  }

  function loadDevices() {
    var raw = '[]';
    try { raw = B.getDevices(); } catch (e) {}
    var devs = [];
    try { devs = JSON.parse(raw) || []; } catch (e) {}

    if (!devs.length) {
      listEl.innerHTML = '';
      setHint('مفيش أجهزة مقترنة. اقترن بـ HC-05 من إعدادات البلوتوث في الموبايل (الرقم السري 1234 أو 0000) وبعدها ارجع واضغط REFRESH.', false);
      return;
    }
    setHint('اضغط على HC-05 بتاع العربية عشان تتصل.', false);
    renderDevices(devs);
  }

  function initBluetooth() {
    var ok = false;
    try { ok = B.hasBluetooth(); } catch (e) {}
    if (!ok) { setHint('الجهاز ده مفيهوش بلوتوث.', true); return; }

    if (!B.hasPermission()) { B.requestPermission(); return; }
    if (!B.isEnabled()) { B.enableBluetooth(); return; }
    loadDevices();
  }

  window.onPermission = function (granted) {
    if (granted) initBluetooth();
    else setHint('لازم تسمح بصلاحية البلوتوث عشان التطبيق يشتغل.', true);
  };

  window.onBluetoothState = function (on) {
    if (on) loadDevices();
    else setHint('شغّل البلوتوث الأول.', true);
  };

  var connecting = false;
  function connectTo(dev) {
    if (connecting) return;
    connecting = true;
    $('#connectingName').textContent = dev.name;
    $('#connecting').classList.add('show');
    S.pendingDevice = dev;
    try { B.connect(dev.address); } catch (e) { window.onConnectFailed('error'); }
  }

  window.onConnected = function (name) {
    connecting = false;
    $('#connecting').classList.remove('show');
    S.connected = true;
    S.name = name || (S.pendingDevice && S.pendingDevice.name) || 'ROVER';
    if (S.pendingDevice) store('lastDevice', S.pendingDevice.address);

    $('#devName').textContent = String(S.name).toUpperCase();
    resetControls();
    show('control');
    toast('CONNECTED', 'ok');
    haptic(40);
    syncCar();
  };

  window.onConnectFailed = function () {
    connecting = false;
    $('#connecting').classList.remove('show');
    S.connected = false;
    toast('CONNECTION FAILED', 'err');
    setHint('الاتصال فشل. اتأكد إن العربية شغالة وإن HC-05 مقترن، وجرب تاني.', true);
    haptic(60);
  };

  window.onDisconnected = function () {
    connecting = false;
    S.connected = false;
    clearHeld();
    stopHorn(true);
    if (S.screen === 'control') {
      show('connect');
      toast('CONNECTION LOST', 'err');
      haptic(80);
      loadDevices();
    }
  };

  $('#btnRefresh').addEventListener('click', function () {
    var b = this;
    b.classList.remove('spin');
    void b.offsetWidth;
    b.classList.add('spin');
    haptic(10);
    initBluetooth();
  });

  $('#btnDemo').addEventListener('click', function () {
    haptic(10);
    S.pendingDevice = null;
    window.onConnected('DEMO');
    // في الوضع التجريبي من غير بلوتوث حقيقي
    S.connected = true;
  });

  /* ---------------- مزامنة حالة التطبيق مع العربية ---------------- */

  function syncCar() {
    var seq = ['X', turnChar(), String(S.speed), S.servo ? 'Q' : 'q', S.alarm ? 'A' : 'a', 'v', 'S'];
    seq.forEach(function (c, i) {
      setTimeout(function () { tx(c); }, 130 * i);
    });
  }

  function resetControls() {
    S.mode = 'X';
    clearHeld();
    renderMode();
    renderSpeed();
    renderServo();
    renderAlarm();
  }

  /* ---------------- أزرار الحركة ---------------- */

  var held = [];
  var lastSent = 'S';

  function cmdNow() { return held.length ? held[held.length - 1] : 'S'; }

  function updateDrive(force) {
    var c = cmdNow();
    if (force || c !== lastSent) {
      lastSent = c;
      tx(c);
    }
  }

  function padsEnabled() { return S.mode === 'X' || S.mode === 'U'; }

  function clearHeld() {
    held.length = 0;
    $$('.pad').forEach(function (p) { p.classList.remove('active'); });
    lastSent = 'S';
  }

  function ripple(el, e) {
    var r = el.getBoundingClientRect();
    var s = document.createElement('i');
    s.className = 'rip';
    s.style.left = (e.clientX - r.left) + 'px';
    s.style.top = (e.clientY - r.top) + 'px';
    el.appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 700);
  }

  function press(c, el, e) {
    if (!padsEnabled() || !S.connected) return;
    if (held.indexOf(c) === -1) held.push(c);
    el.classList.add('active');
    haptic(14);
    ripple(el, e);
    updateDrive();
  }

  function release(c, el) {
    var i = held.indexOf(c);
    if (i > -1) held.splice(i, 1);
    el.classList.remove('active');
    updateDrive();
  }

  $$('.pad').forEach(function (el) {
    var c = el.getAttribute('data-cmd');
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      press(c, el, e);
    });
    var up = function () { release(c, el); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  });

  // إعادة الإرسال: لو حزمة ضاعت العربية متفضلش تمشي لوحدها أو تقف غلط
  setInterval(function () {
    if (S.connected && padsEnabled() && cmdNow() !== 'S') tx(cmdNow());
  }, 130);

  /* ---------------- المودات ---------------- */

  var modesEl = $('#modes');

  function renderMode() {
    var info = MODES[S.mode];
    var idx = { X: 0, Y: 1, Z: 2 }[S.mode];

    $$('.m', modesEl).forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === S.mode);
    });
    $$('.chip').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === S.mode);
    });

    if (idx === undefined) {
      modesEl.classList.add('none');
    } else {
      modesEl.classList.remove('none');
      modesEl.style.setProperty('--i', idx);
    }

    $('#modeName').textContent = info.name;
    $('#modeDesc').textContent = info.desc;

    document.body.classList.toggle('auto', !padsEnabled());
    
    renderServo();
  }

  function setMode(m) {
    if (S.mode === m) return;
    clearHeld();
    S.mode = m;
    tx(MODES[m].char);
    haptic(25);
    renderMode();
  }

  $$('[data-mode]').forEach(function (b) {
    b.addEventListener('click', function () {
      var m = b.getAttribute('data-mode');
      // الضغط على FOLLOW / RADAR وهو شغال بيرجّع لليدوي
      if ((m === 'W' || m === 'U') && S.mode === m) m = 'X';
      setMode(m);
    });
  });

  /* ---------------- السرعة ---------------- */

  var speedEl = $('#speed');
  var speedTimer = null;

  function renderSpeed() {
    speedEl.value = S.speed;
    speedEl.style.setProperty('--p', (S.speed / 9 * 100) + '%');
    $('#speedVal').textContent = S.speed;
  }

  speedEl.addEventListener('input', function () {
    S.speed = parseInt(speedEl.value, 10) || 0;
    renderSpeed();
    clearTimeout(speedTimer);
    speedTimer = setTimeout(function () { tx(String(S.speed)); }, 70);
  });
  speedEl.addEventListener('change', function () {
    clearTimeout(speedTimer);
    tx(String(S.speed));
    haptic(10);
  });

  /* ---------------- السيرفو والإنذار ---------------- */

  function renderServo() {
    var state = 'off';
    if (S.mode === 'U') state = 'wide';
    else if (S.servo && S.mode !== 'Z') state = 'narrow';

    $('#radar').setAttribute('data-sweep', state);
    $('#servoLabel').textContent = state === 'wide' ? 'SWEEP 180°' : (state === 'narrow' ? 'SWEEP ±30°' : 'PARKED');
    $('#tgServo').classList.toggle('on', S.servo);
  }

  function renderAlarm() {
    $('#tgAlarm').classList.toggle('on', S.alarm);
  }

  $('#tgServo').addEventListener('click', function () {
    S.servo = !S.servo;
    tx(S.servo ? 'Q' : 'q');
    haptic(20);
    renderServo();
  });

  $('#tgAlarm').addEventListener('click', function () {
    S.alarm = !S.alarm;
    tx(S.alarm ? 'A' : 'a');
    haptic(20);
    renderAlarm();
  });

  /* ---------------- الكلاكس ---------------- */

  var hornBtn = $('#btnHorn');
  var hornTimer = null;

  function startHorn() {
    if (!S.connected || hornTimer) return;
    hornBtn.classList.add('active');
    haptic(25);
    tx('V');
    hornTimer = setInterval(function () { tx('V'); }, 200);
  }

  function stopHorn(silent) {
    if (hornTimer) { clearInterval(hornTimer); hornTimer = null; }
    hornBtn.classList.remove('active');
    if (!silent && S.connected) {
      tx('v');
      setTimeout(function () { tx('v'); }, 70);
    }
  }

  hornBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { hornBtn.setPointerCapture(e.pointerId); } catch (err) {}
    startHorn();
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) {
    hornBtn.addEventListener(ev, function () { stopHorn(false); });
  });

  var turnEl = $('#turn');
  function turnChar() { return String.fromCharCode(99 + Number(turnEl.value)); }
  function turnLabel() { $('#turnVal').textContent = (250 + turnEl.value * 30) + 'ms'; }
  turnEl.value = load('turn') || 4; turnLabel();
  turnEl.addEventListener('input', turnLabel);
  turnEl.addEventListener('change', function () { store('turn', turnEl.value); tx(turnChar()); });
  $$('[data-c]').forEach(function (b) {
    b.addEventListener('click', function () {
      var c = b.getAttribute('data-c');
      if (c === 'K') { setMode('X'); setTimeout(function () { tx('K'); }, 150); }
      else if (c === 'J') { setMode('X'); setTimeout(function () { tx('J'); }, 150); toast('CALIBRATING', 'ok'); }
      else { S.servo = false; renderServo(); tx(c); }
      haptic(15);
    });
  });
  setInterval(function () { if (S.connected) { try { B.send('p'); } catch (e) {} } }, 300);

  /* ---------------- قطع الاتصال والرجوع ---------------- */

  function disconnectNow() {
    clearHeld();
    stopHorn(true);
    if (S.connected) { tx('S'); tx('v'); }
    S.connected = false;
    show('connect');
    haptic(30);
    try { B.disconnect(); } catch (e) {}
    loadDevices();
  }

  $('#btnDisc').addEventListener('click', disconnectNow);

  // بيناديها الأندرويد لما المستخدم يضغط Back
  window.handleBack = function () {
    if (S.screen === 'control') { disconnectNow(); return true; }
    if (S.screen === 'connect' && connecting) { return true; }
    return false;
  };

  /* ---------------- منع القوائم والإيماءات ---------------- */

  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  /* ---------------- خلفية الجسيمات ---------------- */

  (function particles() {
    var cv = $('#bg');
    var ctx = cv.getContext('2d');
    var W = 0, H = 0, DPR = Math.min(window.devicePixelRatio || 1, 2);
    var pts = [];
    var N = 46;

    function resize() {
      W = window.innerWidth;
      H = window.innerHeight;
      cv.width = W * DPR;
      cv.height = H * DPR;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);

    for (var i = 0; i < N; i++) {
      pts.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        r: Math.random() * 1.6 + 0.6,
        c: Math.random() < 0.5 ? '0,229,255' : (Math.random() < 0.5 ? '124,77,255' : '255,61,203')
      });
    }

    var last = 0;
    function frame(t) {
      requestAnimationFrame(frame);
      if (document.hidden || t - last < 33) return;   // حوالي 30 إطار في الثانية
      last = t;

      ctx.clearRect(0, 0, W, H);

      for (var a = 0; a < N; a++) {
        var p = pts[a];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < -10) p.x = W + 10;
        if (p.x > W + 10) p.x = -10;
        if (p.y < -10) p.y = H + 10;
        if (p.y > H + 10) p.y = -10;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, 6.2832);
        ctx.fillStyle = 'rgba(' + p.c + ',0.8)';
        ctx.fill();

        for (var b = a + 1; b < N; b++) {
          var q = pts[b];
          var dx = p.x - q.x, dy = p.y - q.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 9000) {
            ctx.strokeStyle = 'rgba(' + p.c + ',' + (0.16 * (1 - d2 / 9000)).toFixed(3) + ')';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.stroke();
          }
        }
      }
    }
    requestAnimationFrame(frame);
  })();

  /* ---------------- البداية ---------------- */

  renderSpeed();
  renderMode();
  renderAlarm();

  setTimeout(function () {
    show('connect');
    initBluetooth();
  }, 3300);

})();
