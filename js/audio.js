(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});
  var ctx = null;
  var enabled = true;

  function ensureCtx() {
    if (!enabled) return null;
    if (!ctx) {
      var Ctx = root.AudioContext || root.webkitAudioContext;
      if (Ctx) ctx = new Ctx();
    }
    if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try { ctx.resume(); } catch (_) {}
    }
    return ctx;
  }

  function tone(freq, dur, type, gainVal, delay) {
    var c = ensureCtx();
    if (!c) return;
    try {
      var t0 = c.currentTime + (delay || 0);
      var osc = c.createOscillator();
      var g = c.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(gainVal || 0.12, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + (dur || 0.14));
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + (dur || 0.14) + 0.02);
    } catch (_) {}
  }

  function play(kind) {
    if (!enabled) return;
    if (kind === 'click') {
      tone(540, 0.07, 'triangle', 0.1);
    } else if (kind === 'correct') {
      tone(523.25, 0.12, 'triangle', 0.14, 0);
      tone(659.25, 0.12, 'triangle', 0.14, 0.08);
      tone(783.99, 0.2, 'triangle', 0.16, 0.16);
    } else if (kind === 'oops') {
      tone(280, 0.14, 'sine', 0.1, 0);
      tone(220, 0.16, 'sine', 0.08, 0.1);
    } else if (kind === 'hatch') {
      tone(523.25, 0.1, 'triangle', 0.15, 0);
      tone(659.25, 0.1, 'triangle', 0.15, 0.08);
      tone(783.99, 0.1, 'triangle', 0.15, 0.16);
      tone(1046.5, 0.28, 'triangle', 0.18, 0.24);
    }
  }

  PhonicsGames.Audio = {
    play: play,
    setEnabled: function (v) { enabled = Boolean(v); return enabled; },
    isEnabled: function () { return enabled; }
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
