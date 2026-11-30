(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});

  function isSupported() {
    return Boolean(
      typeof navigator !== 'undefined' &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === 'function' &&
        (root.location ? root.location.protocol !== 'file:' : true)
    );
  }

  /**
   * Optional volume-based mic encouragement ("Say the sound out loud!").
   * Never blocks gameplay if permission is denied or unsupported.
   */
  function listenForLoudSound(onLevel, onHeard, onUnavailable) {
    if (!isSupported()) {
      if (onUnavailable) onUnavailable('unsupported');
      return function () {};
    }
    var stopped = false;
    var streamRef = null;
    var ctxRef = null;

    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then(function (stream) {
        if (stopped) {
          stream.getTracks().forEach(function (t) { t.stop(); });
          return;
        }
        streamRef = stream;
        var AudioCtx = root.AudioContext || root.webkitAudioContext;
        if (!AudioCtx) {
          if (onUnavailable) onUnavailable('no-audiocontext');
          return;
        }
        ctxRef = new AudioCtx();
        var src = ctxRef.createMediaStreamSource(stream);
        var analyser = ctxRef.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        var data = new Uint8Array(analyser.frequencyBinCount);
        var loudFrames = 0;

        function poll() {
          if (stopped) return;
          analyser.getByteFrequencyData(data);
          var sum = 0;
          for (var i = 0; i < data.length; i++) sum += data[i];
          var avg = sum / data.length;
          var pct = Math.min(100, Math.round((avg / 60) * 100));
          if (onLevel) onLevel(pct);
          if (avg >= 22) {
            loudFrames += 1;
            if (loudFrames >= 5) {
              if (onHeard) onHeard();
              return;
            }
          }
          if (typeof root.requestAnimationFrame === 'function') {
            root.requestAnimationFrame(poll);
          }
        }
        poll();
      })
      .catch(function () {
        if (onUnavailable) onUnavailable('denied');
      });

    return function stop() {
      stopped = true;
      if (streamRef) {
        streamRef.getTracks().forEach(function (t) { t.stop(); });
        streamRef = null;
      }
      if (ctxRef && typeof ctxRef.close === 'function') {
        ctxRef.close().catch(function () {});
        ctxRef = null;
      }
    };
  }

  PhonicsGames.Mic = {
    isSupported: isSupported,
    listenForLoudSound: listenForLoudSound
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
