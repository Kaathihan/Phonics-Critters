(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});
  var enabled = true;
  var activeSeqId = 0;
  var voiceCtx = null;
  var bufferCache = Object.create(null);
  var bufferPromises = Object.create(null);
  var failedClips = {};
  var activeSources = [];
  var audioBasePath = 'audio/voice/';

  function canUseWebAudioFetch() {
    try {
      var proto = root.location ? root.location.protocol : '';
      return (
        (proto === 'http:' || proto === 'https:') &&
        typeof root.fetch === 'function' &&
        Boolean(root.AudioContext || root.webkitAudioContext)
      );
    } catch (_) {
      return false;
    }
  }

  function ensureContext() {
    if (!canUseWebAudioFetch()) return null;
    if (!voiceCtx) {
      var Ctx = root.AudioContext || root.webkitAudioContext;
      voiceCtx = new Ctx();
    }
    if (voiceCtx && voiceCtx.state === 'suspended' && typeof voiceCtx.resume === 'function') {
      try { voiceCtx.resume(); } catch (_) {}
    }
    return voiceCtx;
  }

  function stop() {
    activeSeqId += 1;
    for (var i = 0; i < activeSources.length; i++) {
      try {
        activeSources[i].onended = null;
        activeSources[i].stop(0);
      } catch (_) {}
    }
    activeSources = [];
    if (typeof root.speechSynthesis !== 'undefined' && root.speechSynthesis) {
      try { root.speechSynthesis.cancel(); } catch (_) {}
    }
  }

  function unlock() {
    var ctx = ensureContext();
    if (!ctx) return;
    try {
      var silent = ctx.createBuffer(1, 1, 22050);
      var src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch (_) {}
  }

  function loadClipBuffer(clipId) {
    if (bufferCache[clipId]) return Promise.resolve(bufferCache[clipId]);
    if (bufferPromises[clipId]) return bufferPromises[clipId];
    if (failedClips[clipId]) return Promise.reject(new Error('clip-unplayable'));
    var ctx = ensureContext();
    if (!ctx) return Promise.reject(new Error('no-web-audio'));
    var p = root
      .fetch(audioBasePath + clipId + '.m4a', { credentials: 'same-origin' })
      .then(function (resp) {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.arrayBuffer();
      })
      .then(function (arr) {
        return new Promise(function (resolve, reject) {
          // Modern browsers also return a promise here. It rejects alongside the
          // callback (e.g. no AAC codec on Linux Chromium), so mark it handled.
          var pending = ctx.decodeAudioData(arr, resolve, reject);
          if (pending && typeof pending.catch === 'function') pending.catch(function () {});
        });
      })
      .then(function (buf) {
        bufferCache[clipId] = buf;
        return buf;
      })
      .catch(function (err) {
        delete bufferPromises[clipId];
        // Don't refetch a clip this browser can't play; callers fall back to speech
        failedClips[clipId] = true;
        throw err;
      });
    bufferPromises[clipId] = p;
    return p;
  }

  function pickBestVoice() {
    try {
      if (!root.speechSynthesis || typeof root.speechSynthesis.getVoices !== 'function') return null;
      var voices = root.speechSynthesis.getVoices() || [];
      var preferred = ['samantha', 'ava', 'allison', 'google us english', 'aria', 'jenny', 'karen', 'siri'];
      for (var p = 0; p < preferred.length; p++) {
        for (var i = 0; i < voices.length; i++) {
          var v = voices[i];
          if (v && v.name && v.name.toLowerCase().indexOf(preferred[p]) !== -1) return v;
        }
      }
      for (var j = 0; j < voices.length; j++) {
        if (voices[j] && /^en[-_]?US/i.test(voices[j].lang || '')) return voices[j];
      }
    } catch (_) {}
    return null;
  }

  function speakTextFallback(text) {
    if (!enabled) return false;
    if (typeof root.speechSynthesis === 'undefined' || typeof root.SpeechSynthesisUtterance !== 'function') return false;
    try {
      var u = new root.SpeechSynthesisUtterance(String(text || ''));
      var best = pickBestVoice();
      if (best) u.voice = best;
      u.lang = 'en-US';
      u.rate = 0.88;
      u.pitch = 1.08;
      root.speechSynthesis.speak(u);
      return true;
    } catch (_) {
      return false;
    }
  }

  function speakClipsOrText(clipIds, fallbackText) {
    if (!enabled) return false;
    stop();
    var seqId = activeSeqId;
    var list = Array.isArray(clipIds) ? clipIds : [];
    if (list.length > 0 && canUseWebAudioFetch()) {
      var ctx = ensureContext();
      if (ctx) {
        Promise.all(list.map(loadClipBuffer))
          .then(function (buffers) {
            if (!enabled || seqId !== activeSeqId) return;
            var t = ctx.currentTime + 0.02;
            for (var i = 0; i < buffers.length; i++) {
              var src = ctx.createBufferSource();
              src.buffer = buffers[i];
              src.connect(ctx.destination);
              src.start(t);
              activeSources.push(src);
              t += Math.max(0.08, buffers[i].duration - 0.03);
            }
          })
          .catch(function () {
            if (seqId === activeSeqId) speakTextFallback(fallbackText);
          });
        return true;
      }
    }
    return speakTextFallback(fallbackText);
  }

  function setEnabled(val) {
    enabled = Boolean(val);
    if (!enabled) stop();
    return enabled;
  }

  PhonicsGames.Voice = {
    unlock: unlock,
    stop: stop,
    setEnabled: setEnabled,
    isEnabled: function () { return enabled; },
    speakClipsOrText: speakClipsOrText,
    speakText: function (txt) { return speakClipsOrText([], txt); }
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
