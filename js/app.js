(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});
  var Storage = PhonicsGames.Storage;
  var Voice = PhonicsGames.Voice;
  var Curriculum = PhonicsGames.Curriculum;

  var profile = Storage.loadProfile();
  var currentRound = null;
  var stopMic = null;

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
    var choicesEl = document.getElementById('pc-choices');
    var feedbackEl = document.getElementById('pc-feedback');
    var micRow = document.getElementById('pc-mic-row');
    var micFill = document.getElementById('pc-mic-fill');

    if (stopMic) { stopMic(); stopMic = null; }
    if (micFill) micFill.style.width = '0%';
    if (micRow) micRow.hidden = !PhonicsGames.Mic.isSupported();

    emojiEl.textContent = currentRound.displayEmoji;
    promptEl.textContent = currentRound.displayHint;
    feedbackEl.textContent = '';
    choicesEl.innerHTML = '';

    currentRound.choices.forEach(function (card) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pc-choice-btn';
      btn.textContent = card.label;
      btn.addEventListener('click', function () {
        Voice.unlock();
        if (card.key === currentRound.target.key) {
          profile.coins += 5;
          var res = Curriculum.recordAnswer(profile, currentRound, true);
          var msg = 'Woohoo! ' + card.word + '!';
          if (profile.streak > 0 && profile.streak % 3 === 0) {
            var accRes = Storage.unlockNextAccessory(profile);
            if (accRes.unlocked) {
              msg = accRes.accessory.emoji + ' New style: ' + accRes.accessory.name + '!';
            }
          }
          if (res.promoted) msg = '🌟 Power up! Ready for new word adventures!';
          Storage.saveProfile(profile);
          updateHeader();
          feedbackEl.textContent = msg;
          Voice.speakText(msg);
          setTimeout(renderRound, 1200);
        } else {
          btn.classList.add('is-wrong');
          btn.disabled = true;
          Curriculum.recordAnswer(profile, currentRound, false);
          Storage.saveProfile(profile);
          feedbackEl.textContent = 'Try another one!';
          Voice.speakText('Oops! Try another one!');
        }
      });
      choicesEl.appendChild(btn);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    updateHeader();

    document.getElementById('pc-speak-btn').addEventListener('click', function () {
      Voice.unlock();
      if (currentRound) Voice.speakText(currentRound.spokenPrompt);
    });

    document.getElementById('pc-critter').addEventListener('click', function () {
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
      Voice.unlock();
      var res = Storage.hatchPrizeCritter(profile);
      if (res.hatched) {
        Storage.saveProfile(profile);
        updateHeader();
        document.getElementById('pc-feedback').textContent = 'Yay! Hatched ' + res.critter.name + ' ' + res.critter.emoji;
        Voice.speakText('Yay! You hatched ' + res.critter.name + '!');
      }
    });

    document.getElementById('pc-mic-btn').addEventListener('click', function () {
      var micFill = document.getElementById('pc-mic-fill');
      var feedbackEl = document.getElementById('pc-feedback');
      if (stopMic) stopMic();
      stopMic = PhonicsGames.Mic.listenForLoudSound(
        function (pct) { if (micFill) micFill.style.width = pct + '%'; },
        function () {
          if (stopMic) stopMic();
          profile.coins += 2;
          Storage.saveProfile(profile);
          updateHeader();
          feedbackEl.textContent = 'Awesome voice! +2 🪙';
        },
        function () { feedbackEl.textContent = 'Tap mode ready!'; }
      );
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
