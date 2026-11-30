(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});

  var LETTER_CARDS = [
    { letter: 'A', sound: 'ah', word: 'Apple', emoji: '🍎' },
    { letter: 'B', sound: 'buh', word: 'Bear', emoji: '🐻' },
    { letter: 'C', sound: 'kuh', word: 'Cat', emoji: '🐱' },
    { letter: 'D', sound: 'duh', word: 'Duck', emoji: '🦆' },
    { letter: 'F', sound: 'fuh', word: 'Frog', emoji: '🐸' },
    { letter: 'M', sound: 'mmm', word: 'Moon', emoji: '🌙' },
    { letter: 'P', sound: 'puh', word: 'Panda', emoji: '🐼' },
    { letter: 'S', sound: 'sss', word: 'Star', emoji: '⭐' }
  ];

  var lastLetter = '';

  function generateRound(rng) {
    var r = typeof rng === 'function' ? rng : Math.random;
    var pool = LETTER_CARDS.filter(function (c) { return c.letter !== lastLetter; });
    var target = pool[Math.floor(r() * pool.length) % pool.length];
    lastLetter = target.letter;

    var distractors = LETTER_CARDS.filter(function (c) { return c.letter !== target.letter; });
    var picks = [target];
    while (picks.length < 3 && distractors.length > 0) {
      var idx = Math.floor(r() * distractors.length) % distractors.length;
      picks.push(distractors.splice(idx, 1)[0]);
    }
    picks.sort(function () { return r() - 0.5; });

    return {
      target: target,
      choices: picks,
      spokenPrompt: 'Our ' + target.word + ' friend loves the ' + target.sound + ' sound! Tap the letter for ' + target.word + '!'
    };
  }

  PhonicsGames.Curriculum = {
    LETTER_CARDS: LETTER_CARDS,
    generateRound: generateRound
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
