(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});

  var LETTER_ALIASES = {
    A: ['a', 'ay', 'ah', 'eh', 'hey', 'apple'],
    B: ['b', 'be', 'bee', 'buh', 'ba', 'bear'],
    C: ['c', 'see', 'sea', 'kuh', 'ka', 'cat'],
    D: ['d', 'dee', 'duh', 'da', 'duck'],
    E: ['e', 'eh', 'ee', 'elephant'],
    F: ['f', 'ef', 'eff', 'fuh', 'fa', 'frog'],
    G: ['g', 'gee', 'guh', 'ga', 'giraffe'],
    H: ['h', 'aitch', 'huh', 'ha', 'hippo'],
    I: ['i', 'eye', 'ih', 'ee', 'iguana'],
    J: ['j', 'jay', 'juh', 'ja', 'jellyfish'],
    K: ['k', 'kay', 'kuh', 'ka', 'kangaroo'],
    L: ['l', 'el', 'ell', 'lll', 'la', 'luh', 'lion'],
    M: ['m', 'em', 'mmm', 'ma', 'muh', 'moon'],
    N: ['n', 'en', 'nnn', 'na', 'nuh', 'narwhal'],
    O: ['o', 'oh', 'ah', 'aw', 'octopus'],
    P: ['p', 'pee', 'pea', 'puh', 'pa', 'panda'],
    Q: ['q', 'cue', 'queue', 'kwuh', 'kwa', 'queen'],
    R: ['r', 'are', 'ar', 'rrr', 'ra', 'ruh', 'rabbit'],
    S: ['s', 'ess', 'sss', 'sa', 'suh', 'star'],
    T: ['t', 'tee', 'tea', 'tuh', 'ta', 'turtle'],
    U: ['u', 'you', 'uh', 'oo', 'umbrella'],
    V: ['v', 'vee', 'vvv', 'va', 'vuh', 'volcano'],
    W: ['w', 'double u', 'double you', 'wuh', 'wa', 'whale'],
    X: ['x', 'ex', 'ks', 'xylophone'],
    Y: ['y', 'why', 'yuh', 'ya', 'yak'],
    Z: ['z', 'zee', 'zed', 'zzz', 'za', 'zuh', 'zebra']
  };

  function getSpeechRecognitionCtor() {
    return root.SpeechRecognition || root.webkitSpeechRecognition || null;
  }

  function hasSpeechRecognition() {
    return Boolean(
      getSpeechRecognitionCtor() &&
        (root.location ? root.location.protocol !== 'file:' : true)
    );
  }

  function isSupported() {
    return hasSpeechRecognition();
  }

  function normalizeSpeech(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\b(the|a|an|letter|sound|word|it|is|its|say|says)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Checks whether a recognized speech transcript matches the current round's target.
   * Rejects unrelated letters/words so random speech never triggers a false reward.
   */
  function matchesTarget(transcript, round) {
    if (!round || !round.target) return false;
    var norm = normalizeSpeech(transcript);
    if (!norm) return false;
    var tokens = norm.split(' ');
    var key = String(round.target.key || '').toUpperCase();
    var word = String(round.target.word || '').toLowerCase();

    if (round.stage >= 1 || key.length > 1) {
      var targetWord = key.toLowerCase();
      return norm === targetWord || tokens.indexOf(targetWord) !== -1;
    }

    var aliases = LETTER_ALIASES[key] || [key.toLowerCase()];
    if (word && aliases.indexOf(word) === -1) aliases = aliases.concat([word]);
    for (var i = 0; i < aliases.length; i++) {
      var alias = aliases[i];
      if (norm === alias) return true;
      if (alias.indexOf(' ') === -1 && tokens.indexOf(alias) !== -1) return true;
    }
    return false;
  }

  /**
   * Listens for spoken speech using Web Speech API and verifies it against the round target.
   * callbacks: { onLevel(pct), onMatch(heard), onMismatch(heard), onUnavailable(reason) }
   */
  function listenForTarget(round, callbacks) {
    var cb = callbacks || {};
    var Rec = getSpeechRecognitionCtor();
    if (!Rec || (root.location && root.location.protocol === 'file:')) {
      if (cb.onUnavailable) cb.onUnavailable('unsupported');
      return function () {};
    }

    var stopped = false;
    var settled = false;
    var rec = new Rec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 5;

    var pulseTimer = null;
    if (typeof root.setInterval === 'function' && cb.onLevel) {
      var phase = 0;
      pulseTimer = root.setInterval(function () {
        if (stopped || settled) return;
        phase = (phase + 1) % 6;
        cb.onLevel(25 + phase * 10);
      }, 140);
    }

    function cleanup() {
      if (pulseTimer && typeof root.clearInterval === 'function') {
        root.clearInterval(pulseTimer);
        pulseTimer = null;
      }
    }

    rec.onresult = function (event) {
      if (stopped || settled) return;
      settled = true;
      cleanup();
      var resList = event && event.results && event.results[0];
      var bestRaw = '';
      var matched = false;
      if (resList) {
        for (var i = 0; i < resList.length; i++) {
          var alt = resList[i] && resList[i].transcript ? String(resList[i].transcript).trim() : '';
          if (i === 0) bestRaw = alt;
          if (matchesTarget(alt, round)) {
            matched = true;
            bestRaw = alt;
            break;
          }
        }
      }
      if (cb.onLevel) cb.onLevel(matched ? 100 : 35);
      if (matched) {
        if (cb.onMatch) cb.onMatch(bestRaw);
      } else {
        if (cb.onMismatch) cb.onMismatch(bestRaw);
      }
    };

    rec.onerror = function (event) {
      if (stopped || settled) return;
      settled = true;
      cleanup();
      if (cb.onLevel) cb.onLevel(0);
      var err = event && event.error ? String(event.error) : 'error';
      if (cb.onUnavailable) cb.onUnavailable(err);
    };

    rec.onend = function () {
      cleanup();
      if (!stopped && !settled) {
        settled = true;
        if (cb.onLevel) cb.onLevel(0);
        if (cb.onUnavailable) cb.onUnavailable('no-speech');
      }
    };

    try {
      rec.start();
    } catch (_) {
      cleanup();
      if (cb.onUnavailable) cb.onUnavailable('start-failed');
    }

    return function stop() {
      stopped = true;
      cleanup();
      try { rec.abort(); } catch (_) {}
    };
  }

  PhonicsGames.Mic = {
    isSupported: isSupported,
    hasSpeechRecognition: hasSpeechRecognition,
    matchesTarget: matchesTarget,
    listenForTarget: listenForTarget
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
