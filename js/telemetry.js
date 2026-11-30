(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});
  var remoteEndpoint = '';

  function configureRemoteSync(opts) {
    if (opts && typeof opts.endpointUrl === 'string') {
      remoteEndpoint = opts.endpointUrl.trim();
    }
  }

  function recordAttempt(profile, round, isCorrect) {
    if (!profile) return;
    if (!Array.isArray(profile.telemetryLog)) profile.telemetryLog = [];
    profile.telemetryLog.push({
      ts: Date.now(),
      playerName: profile.playerName || 'Sprout',
      stage: profile.stage || 0,
      mode: round ? round.mode : 'letter_sound',
      target: round && round.target ? round.target.key : '',
      correct: Boolean(isCorrect)
    });
    if (profile.telemetryLog.length > 200) {
      profile.telemetryLog = profile.telemetryLog.slice(-200);
    }
  }

  function flushRemote(profile) {
    if (!remoteEndpoint || typeof root.fetch !== 'function' || !profile) return Promise.resolve(false);
    try {
      return root
        .fetch(remoteEndpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            schemaVersion: 1,
            playerName: profile.playerName || 'Sprout',
            stage: profile.stage || 0,
            totalCorrect: profile.totalCorrect || 0,
            totalAttempts: profile.totalAttempts || 0,
            recentLogs: Array.isArray(profile.telemetryLog) ? profile.telemetryLog.slice(-40) : []
          })
        })
        .then(function (r) { return r.ok; })
        .catch(function () { return false; });
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  PhonicsGames.Telemetry = {
    configureRemoteSync: configureRemoteSync,
    recordAttempt: recordAttempt,
    flushRemote: flushRemote
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
