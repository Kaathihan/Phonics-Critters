(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});
  var remoteEndpoint = '';

  var MODE_LABELS = {
    letter_sound: 'Letter Sounds (A-Z)',
    sound_blend: 'Sound It Out (CVC)',
    word_family: 'Word Families & Rhymes'
  };

  function configureRemoteSync(opts) {
    if (opts && typeof opts.endpointUrl === 'string') {
      remoteEndpoint = opts.endpointUrl.trim();
    }
  }

  function recordAttempt(profile, round, isCorrect, chosen) {
    if (!profile) return;
    if (!Array.isArray(profile.telemetryLog)) profile.telemetryLog = [];
    var targetKey = round && round.target ? round.target.key : '';
    var promptLabel = round && round.displayHint ? round.displayHint : targetKey;
    profile.telemetryLog.push({
      ts: Date.now(),
      playerName: profile.playerName || 'Sprout',
      game: round && round.mode ? round.mode : 'letter_sound',
      stage: profile.stage || 0,
      mode: round ? round.mode : 'letter_sound',
      target: targetKey,
      prompt: promptLabel,
      chosen: chosen !== undefined ? String(chosen) : targetKey,
      correct: Boolean(isCorrect)
    });
    if (profile.telemetryLog.length > 200) {
      profile.telemetryLog = profile.telemetryLog.slice(-200);
    }
  }

  function buildSkillSummary(profile) {
    var logs = Array.isArray(profile && profile.telemetryLog) ? profile.telemetryLog : [];
    var byMode = Object.create(null);
    var totalCorrect = 0;

    for (var i = 0; i < logs.length; i++) {
      var ev = logs[i];
      var m = ev.mode || ev.game || 'letter_sound';
      if (!byMode[m]) byMode[m] = { skill: m, label: MODE_LABELS[m] || m, attempts: 0, correct: 0 };
      byMode[m].attempts += 1;
      if (ev.correct) {
        byMode[m].correct += 1;
        totalCorrect += 1;
      }
    }

    var skills = Object.keys(byMode).map(function (k) {
      var s = byMode[k];
      return {
        skill: s.skill,
        label: s.label,
        attempts: s.attempts,
        correct: s.correct,
        accuracyPct: s.attempts ? Math.round((s.correct / s.attempts) * 100) : 0,
        avgResponseMs: 0,
        tapCountRatePct: 0
      };
    });

    var stats = (profile && profile.letterStats) || {};
    var needsPractice = [];
    Object.keys(stats).forEach(function (key) {
      var st = stats[key];
      if (!st || !st.attempts) return;
      var misses = Math.max(0, st.attempts - (st.correct || 0));
      if (misses > 0) {
        needsPractice.push({
          prompt: key.length === 1 ? 'Letter ' + key : 'Word ' + key,
          misses: misses,
          attempts: st.attempts,
          accuracyPct: Math.round(((st.correct || 0) / st.attempts) * 100)
        });
      }
    });
    needsPractice.sort(function (a, b) {
      return b.misses - a.misses || a.accuracyPct - b.accuracyPct;
    });

    return {
      totalEvents: logs.length,
      overallAccuracyPct: logs.length ? Math.round((totalCorrect / logs.length) * 100) : null,
      skills: skills,
      needsPractice: needsPractice.slice(0, 10)
    };
  }

  function buildReportPayload(profile) {
    return {
      schemaVersion: 2,
      player: {
        name: (profile && profile.playerName) || 'Sprout',
        currentLevel: (profile && profile.stage) || 0,
        coins: (profile && profile.coins) || 0,
        unlockedCritters: (profile && profile.unlockedCritters) || ['bunny']
      },
      skillSummary: buildSkillSummary(profile),
      telemetryLog: Array.isArray(profile && profile.telemetryLog) ? profile.telemetryLog.slice(-40) : []
    };
  }

  function flushRemote(profile) {
    if (!remoteEndpoint || typeof root.fetch !== 'function' || !profile) return Promise.resolve(false);
    try {
      return root
        .fetch(remoteEndpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildReportPayload(profile))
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
    buildSkillSummary: buildSkillSummary,
    buildReportPayload: buildReportPayload,
    flushRemote: flushRemote
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
