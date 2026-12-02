(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});
  var Storage = PhonicsGames.Storage;
  var AudioSfx = PhonicsGames.Audio;
  var Voice = PhonicsGames.Voice;
  var Telemetry = PhonicsGames.Telemetry;
  var Curriculum = PhonicsGames.Curriculum;

  var profile = Storage.loadProfile();
  var currentRound = null;
  var playMode = 'story';
  var stopMic = null;
  var audioUnlocked = false;
  var particles = [];
  var critterHop = 0;
  var critterWobble = 0;
  var roundSolved = false;
  var micBonusAwarded = false;

  function spawnConfetti() {
    var colors = ['#ff6b6b', '#ffd43b', '#51cf66', '#339af0', '#cc5de8'];
    for (var i = 0; i < 24; i++) {
      particles.push({
        x: 110 + Math.random() * 80,
        y: 80,
        vx: (Math.random() - 0.5) * 6,
        vy: -3 - Math.random() * 4,
        color: colors[i % colors.length],
        life: 40 + Math.random() * 20
      });
    }
    critterHop = 1;
  }

  function startCanvasLoop() {
    var canvas = document.getElementById('pc-critter-canvas');
    if (!canvas || typeof canvas.getContext !== 'function') return;
    var ctx = canvas.getContext('2d');
    var startMs = Date.now();

    function tick() {
      var t = (Date.now() - startMs) / 1000;
      var w = canvas.width;
      var h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      var sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#c5f6fa');
      sky.addColorStop(1, '#d8f5a2');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Grassy hill
      ctx.fillStyle = '#8ce99a';
      ctx.fillRect(0, h - 34, w, 34);

      var critter = Storage.getCritterById(profile.selectedCritter);
      var acc = Storage.getAccessoryById(profile.selectedAccessory);
      var bounce = critterWobble > 0 ? 0 : Math.abs(Math.sin(t * 3.2)) * 12 + critterHop * 22;
      var wobbleX = critterWobble > 0 ? Math.sin(critterWobble * 28) * 10 * critterWobble : 0;
      if (critterHop > 0) critterHop = Math.max(0, critterHop - 0.04);
      if (critterWobble > 0) critterWobble = Math.max(0, critterWobble - 0.045);

      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '60px sans-serif';
      ctx.fillText(critter.emoji, 140 + wobbleX, h - 30 - bounce);
      if (acc.emoji) {
        ctx.font = '32px sans-serif';
        ctx.fillText(acc.emoji, 140 + wobbleX, h - 78 - bounce);
      }
      ctx.restore();

      for (var i = particles.length - 1; i >= 0; i--) {
        var pt = particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.18;
        pt.life -= 1;
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x, pt.y, 7, 7);
        if (pt.life <= 0) particles.splice(i, 1);
      }

      if (typeof root.requestAnimationFrame === 'function') {
        root.requestAnimationFrame(tick);
      }
    }
    tick();
  }

  function speakRound(round) {
    if (!round) return;
    var clips = round.voiceClip ? [round.voiceClip] : [];
    Voice.speakClipsOrText(clips, round.spokenPrompt);
  }

  function updateHeader() {
    var critter = Storage.getCritterById(profile.selectedCritter);
    var acc = Storage.getAccessoryById(profile.selectedAccessory);
    document.getElementById('pc-coins').textContent = '🪙 ' + profile.coins;
    document.getElementById('pc-critter').textContent = critter.emoji + (acc.emoji || '') + ' ' + critter.name;

    var prizeRow = document.getElementById('pc-prize-row');
    var prizeBtn = document.getElementById('pc-prize-btn');
    var cost = Storage.getNextPrizeCost(profile);
    var hasLocked = profile.unlockedCritters.length < Storage.CRITTER_CATALOG.length;
    prizeRow.hidden = !(hasLocked && profile.coins >= cost);
    prizeBtn.textContent = '🥚 Hatch Mystery Egg! (' + cost + ' 🪙)';
  }

  function renderRound() {
    currentRound = Curriculum.generateRound(profile.stage);
    var emojiEl = document.getElementById('pc-story-emoji');
    var promptEl = document.getElementById('pc-story-prompt');
    var tilesEl = document.getElementById('pc-sound-tiles');
    var choicesEl = document.getElementById('pc-choices');
    var feedbackEl = document.getElementById('pc-feedback');
    var micRow = document.getElementById('pc-mic-row');
    var micFill = document.getElementById('pc-mic-fill');

    if (stopMic) { stopMic(); stopMic = null; }
    roundSolved = false;
    micBonusAwarded = false;
    critterWobble = 0;
    if (micFill) {
      micFill.style.width = '0%';
      micFill.className = 'pc-mic-fill';
    }
    if (micRow) micRow.hidden = !PhonicsGames.Mic.isSupported();

    emojiEl.textContent = currentRound.displayEmoji;
    promptEl.textContent = currentRound.displayHint;
    feedbackEl.textContent = '';
    feedbackEl.className = 'pc-feedback';
    choicesEl.innerHTML = '';
    choicesEl.setAttribute('data-target-key', currentRound.target.key);

    if (tilesEl) {
      tilesEl.innerHTML = '';
      var tiles = Array.isArray(currentRound.soundTiles) ? currentRound.soundTiles : [];
      tilesEl.hidden = currentRound.stage === 0 || tiles.length <= 1;
      tiles.forEach(function (tile) {
        var tBtn = document.createElement('button');
        tBtn.type = 'button';
        tBtn.className = 'pc-sound-tile';
        tBtn.textContent = tile.letter;
        tBtn.addEventListener('click', function () {
          audioUnlocked = true;
          Voice.unlock();
          AudioSfx.play('click');
          Voice.speakText(tile.sound);
        });
        tilesEl.appendChild(tBtn);
      });
    }

    currentRound.choices.forEach(function (card, idx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pc-choice-btn' + (playMode === 'bubbles' ? ' is-bubble' : '');
      btn.setAttribute('data-testid', 'pc-choice-' + idx);
      btn.setAttribute('data-choice-key', card.key);
      btn.textContent = card.label;
      btn.addEventListener('click', function () {
        if (roundSolved) return;
        audioUnlocked = true;
        Voice.unlock();
        if (card.key === currentRound.target.key) {
          roundSolved = true;
          btn.classList.add('is-correct');
          profile.coins += 5;
          var res = Curriculum.recordAnswer(profile, currentRound, true);
          Telemetry.recordAttempt(profile, currentRound, true, card.word || card.key);
          AudioSfx.play('correct');
          spawnConfetti();

          var yayClips = ['yay_1', 'yay_2', 'yay_3'];
          var clip = yayClips[profile.totalCorrect % yayClips.length];
          var msg = 'Woohoo! ' + card.word + '!';
          if (profile.streak > 0 && profile.streak % 3 === 0) {
            var accRes = Storage.unlockNextAccessory(profile);
            if (accRes.unlocked) {
              clip = 'new_style';
              msg = accRes.accessory.emoji + ' New style: ' + accRes.accessory.name + '!';
            }
          }
          if (res.promoted) {
            clip = 'power_up';
            msg = '🌟 Power up! Ready for new words!';
          }
          Storage.saveProfile(profile);
          Telemetry.flushRemote(profile);
          updateHeader();
          feedbackEl.className = 'pc-feedback is-correct';
          feedbackEl.textContent = msg;
          Voice.speakClipsOrText([clip], msg);
          setTimeout(renderRound, 1250);
        } else {
          btn.classList.add('is-wrong');
          btn.disabled = true;
          critterWobble = 1;
          Curriculum.recordAnswer(profile, currentRound, false);
          Telemetry.recordAttempt(profile, currentRound, false, card.word || card.key);
          AudioSfx.play('oops');
          Storage.saveProfile(profile);
          feedbackEl.className = 'pc-feedback is-wrong';
          feedbackEl.textContent = 'Oops! Try another one!';
          Voice.speakClipsOrText(['oops'], 'Oops! Try another one!');
        }
      });
      choicesEl.appendChild(btn);
    });

    if (audioUnlocked) {
      speakRound(currentRound);
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    // The public GitHub Pages demo has no /api/log backend, so keep progress local there.
    var isStaticDemo = root.location && /\.github\.io$/i.test(root.location.hostname || '');
    if (root.location && !isStaticDemo && (root.location.protocol === 'http:' || root.location.protocol === 'https:')) {
      Telemetry.configureRemoteSync({ endpointUrl: '/api/log' });
    }
    updateHeader();
    startCanvasLoop();

    function unlockAndSpeak() {
      audioUnlocked = true;
      Voice.unlock();
      AudioSfx.play('click');
      speakRound(currentRound);
    }

    document.getElementById('pc-speak-btn').addEventListener('click', unlockAndSpeak);
    document.getElementById('pc-story-emoji').addEventListener('click', unlockAndSpeak);

    document.getElementById('pc-mode-story').addEventListener('click', function () {
      playMode = 'story';
      document.getElementById('pc-mode-story').classList.add('is-active');
      document.getElementById('pc-mode-bubbles').classList.remove('is-active');
      AudioSfx.play('click');
      renderRound();
    });

    document.getElementById('pc-mode-bubbles').addEventListener('click', function () {
      playMode = 'bubbles';
      document.getElementById('pc-mode-bubbles').classList.add('is-active');
      document.getElementById('pc-mode-story').classList.remove('is-active');
      AudioSfx.play('click');
      renderRound();
    });

    document.getElementById('pc-critter').addEventListener('click', function () {
      AudioSfx.play('click');
      var accs = profile.unlockedAccessories;
      if (accs.length > 1) {
        var idx = accs.indexOf(profile.selectedAccessory);
        profile.selectedAccessory = accs[(idx + 1) % accs.length];
      } else if (profile.unlockedCritters.length > 1) {
        var cIdx = profile.unlockedCritters.indexOf(profile.selectedCritter);
        profile.selectedCritter = profile.unlockedCritters[(cIdx + 1) % profile.unlockedCritters.length];
      }
      Storage.saveProfile(profile);
      updateHeader();
    });

    document.getElementById('pc-prize-btn').addEventListener('click', function () {
      audioUnlocked = true;
      Voice.unlock();
      var res = Storage.hatchPrizeCritter(profile);
      if (res.hatched) {
        AudioSfx.play('hatch');
        spawnConfetti();
        Storage.saveProfile(profile);
        updateHeader();
        document.getElementById('pc-feedback').textContent = 'Yay! Hatched ' + res.critter.name + ' ' + res.critter.emoji;
        Voice.speakClipsOrText(['hatched'], 'Yay! You hatched ' + res.critter.name + '!');
      }
    });

    document.getElementById('pc-mic-btn').addEventListener('click', function () {
      var micFill = document.getElementById('pc-mic-fill');
      var feedbackEl = document.getElementById('pc-feedback');
      if (stopMic) stopMic();
      if (micFill) {
        micFill.style.width = '20%';
        micFill.className = 'pc-mic-fill';
      }
      feedbackEl.className = 'pc-feedback';
      feedbackEl.textContent = 'Listening... say "' + currentRound.target.key + '"!';
      stopMic = PhonicsGames.Mic.listenForTarget(currentRound, {
        onLevel: function (pct) { if (micFill) micFill.style.width = pct + '%'; },
        onMatch: function () {
          if (stopMic) { stopMic(); stopMic = null; }
          if (micFill) micFill.className = 'pc-mic-fill is-correct';
          AudioSfx.play('correct');
          spawnConfetti();
          if (!micBonusAwarded) {
            micBonusAwarded = true;
            profile.coins += 2;
            Storage.saveProfile(profile);
            updateHeader();
            feedbackEl.className = 'pc-feedback is-correct';
            feedbackEl.textContent = 'Great! You said ' + currentRound.target.key + '! +2 🪙';
          } else {
            feedbackEl.className = 'pc-feedback is-correct';
            feedbackEl.textContent = 'Great! You said ' + currentRound.target.key + '!';
          }
        },
        onMismatch: function (heard) {
          if (stopMic) { stopMic(); stopMic = null; }
          if (micFill) micFill.className = 'pc-mic-fill is-wrong';
          critterWobble = 1;
          AudioSfx.play('oops');
          feedbackEl.className = 'pc-feedback is-wrong';
          feedbackEl.textContent = heard
            ? 'Heard "' + heard + '" — try saying "' + currentRound.target.key + '"!'
            : 'Oops! Try saying "' + currentRound.target.key + '"!';
          Voice.speakClipsOrText(['oops'], 'Oops! Try saying ' + currentRound.target.key + '!');
        },
        onUnavailable: function (reason) {
          if (stopMic) { stopMic(); stopMic = null; }
          if (micFill) micFill.className = 'pc-mic-fill';
          feedbackEl.className = 'pc-feedback';
          feedbackEl.textContent =
            reason === 'not-allowed' || reason === 'service-not-allowed'
              ? 'Mic permission needed — tap the answer!'
              : "Didn't catch that — tap 🎤 and try again!";
        }
      });
    });

    var modal = document.getElementById('pc-grownup-modal');
    var gateBox = document.getElementById('pc-gate-box');
    var statsBox = document.getElementById('pc-stats-box');
    document.getElementById('pc-gear-btn').addEventListener('click', function () {
      gateBox.hidden = false;
      statsBox.hidden = true;
      document.getElementById('pc-gate-input').value = '';
      modal.hidden = false;
    });
    document.getElementById('pc-gate-ok').addEventListener('click', function () {
      if (Number(document.getElementById('pc-gate-input').value) === 12) {
        gateBox.hidden = true;
        statsBox.hidden = false;
        var pct = profile.totalAttempts ? Math.round((profile.totalCorrect / profile.totalAttempts) * 100) : 0;
        document.getElementById('pc-stats-summary').textContent =
          profile.playerName + ' | Attempts: ' + profile.totalAttempts + ' | Accuracy: ' + pct + '%';
        document.getElementById('pc-stage-select').value = String(profile.stage);
        var weak = Object.keys(profile.letterStats || {}).filter(function (k) {
          var st = profile.letterStats[k];
          return st && st.attempts > 0 && st.correct / st.attempts < 0.7;
        });
        document.getElementById('pc-needs-practice').textContent =
          weak.length > 0 ? 'Needs practice: ' + weak.join(', ') : 'Doing great across practiced letters!';
      }
    });
    document.getElementById('pc-stage-select').addEventListener('change', function (e) {
      profile.stage = Number(e.target.value) || 0;
      Storage.saveProfile(profile);
      renderRound();
    });
    document.getElementById('pc-modal-close').addEventListener('click', function () {
      modal.hidden = true;
    });

    renderRound();
  });
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
