(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});
  var coins = 0;
  var currentRound = null;
  var stopMic = null;

  function speakText(text) {
    if (typeof root.speechSynthesis === 'undefined' || typeof root.SpeechSynthesisUtterance !== 'function') return;
    try {
      root.speechSynthesis.cancel();
      var u = new root.SpeechSynthesisUtterance(text);
      u.rate = 0.92;
      u.pitch = 1.08;
      root.speechSynthesis.speak(u);
    } catch (e) {}
  }

  function renderRound() {
    currentRound = PhonicsGames.Curriculum.generateRound();
    var emojiEl = document.getElementById('pc-story-emoji');
    var promptEl = document.getElementById('pc-story-prompt');
    var choicesEl = document.getElementById('pc-choices');
    var feedbackEl = document.getElementById('pc-feedback');
    var micRow = document.getElementById('pc-mic-row');
    var micFill = document.getElementById('pc-mic-fill');

    if (stopMic) {
      stopMic();
      stopMic = null;
    }
    if (micFill) micFill.style.width = '0%';
    if (micRow) micRow.hidden = !PhonicsGames.Mic.isSupported();

    emojiEl.textContent = currentRound.target.emoji;
    promptEl.textContent = currentRound.target.word + ' (' + currentRound.target.sound + ')';
    feedbackEl.textContent = '';
    choicesEl.innerHTML = '';

    currentRound.choices.forEach(function (card) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pc-choice-btn';
      btn.textContent = card.letter;
      btn.addEventListener('click', function () {
        if (card.letter === currentRound.target.letter) {
          coins += 5;
          document.getElementById('pc-coins').textContent = '🪙 ' + coins;
          feedbackEl.textContent = 'Woohoo! ' + card.letter + ' is for ' + card.word + '!';
          speakText('Woohoo! ' + card.letter + ' is for ' + card.word + '!');
          setTimeout(renderRound, 1100);
        } else {
          btn.classList.add('is-wrong');
          btn.disabled = true;
          feedbackEl.textContent = 'Try another letter!';
          speakText('Oops! Try another letter!');
        }
      });
      choicesEl.appendChild(btn);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('pc-speak-btn').addEventListener('click', function () {
      if (currentRound) speakText(currentRound.spokenPrompt);
    });
    document.getElementById('pc-mic-btn').addEventListener('click', function () {
      var micFill = document.getElementById('pc-mic-fill');
      var feedbackEl = document.getElementById('pc-feedback');
      if (stopMic) stopMic();
      stopMic = PhonicsGames.Mic.listenForLoudSound(
        function (pct) { if (micFill) micFill.style.width = pct + '%'; },
        function () {
          if (stopMic) stopMic();
          feedbackEl.textContent = 'Awesome voice! +2 🪙';
          coins += 2;
          document.getElementById('pc-coins').textContent = '🪙 ' + coins;
        },
        function () {
          feedbackEl.textContent = 'Tap mode ready!';
        }
      );
    });
    renderRound();
  });
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
