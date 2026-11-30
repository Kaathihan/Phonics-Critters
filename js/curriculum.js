(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});

  var LETTER_CARDS = [
    { letter: 'A', sound: 'ah', word: 'Apple', emoji: '🍎' },
    { letter: 'B', sound: 'buh', word: 'Bear', emoji: '🐻' },
    { letter: 'C', sound: 'kuh', word: 'Cat', emoji: '🐱' },
    { letter: 'D', sound: 'duh', word: 'Duck', emoji: '🦆' },
    { letter: 'E', sound: 'eh', word: 'Elephant', emoji: '🐘' },
    { letter: 'F', sound: 'fuh', word: 'Frog', emoji: '🐸' },
    { letter: 'G', sound: 'guh', word: 'Giraffe', emoji: '🦒' },
    { letter: 'H', sound: 'huh', word: 'Hippo', emoji: '🦛' },
    { letter: 'I', sound: 'ih', word: 'Iguana', emoji: '🦎' },
    { letter: 'J', sound: 'juh', word: 'Jellyfish', emoji: '🪼' },
    { letter: 'K', sound: 'kuh', word: 'Kangaroo', emoji: '🦘' },
    { letter: 'L', sound: 'lll', word: 'Lion', emoji: '🦁' },
    { letter: 'M', sound: 'mmm', word: 'Moon', emoji: '🌙' },
    { letter: 'N', sound: 'nnn', word: 'Narwhal', emoji: '🐳' },
    { letter: 'O', sound: 'ah', word: 'Octopus', emoji: '🐙' },
    { letter: 'P', sound: 'puh', word: 'Panda', emoji: '🐼' },
    { letter: 'Q', sound: 'kwuh', word: 'Queen', emoji: '👑' },
    { letter: 'R', sound: 'rrr', word: 'Rabbit', emoji: '🐰' },
    { letter: 'S', sound: 'sss', word: 'Star', emoji: '⭐' },
    { letter: 'T', sound: 'tuh', word: 'Turtle', emoji: '🐢' },
    { letter: 'U', sound: 'uh', word: 'Umbrella', emoji: '☂️' },
    { letter: 'V', sound: 'vvv', word: 'Volcano', emoji: '🌋' },
    { letter: 'W', sound: 'wuh', word: 'Whale', emoji: '🐋' },
    { letter: 'X', sound: 'ks', word: 'Xylophone', emoji: '🎵' },
    { letter: 'Y', sound: 'yuh', word: 'Yak', emoji: '🐃' },
    { letter: 'Z', sound: 'zzz', word: 'Zebra', emoji: '🦓' }
  ];

  var CVC_WORDS = [
    { word: 'CAT', sounds: 'kuh ah tuh', emoji: '🐱' },
    { word: 'DOG', sounds: 'duh aw guh', emoji: '🐶' },
    { word: 'SUN', sounds: 'sss uh nnn', emoji: '☀️' },
    { word: 'BUG', sounds: 'buh uh guh', emoji: '🐞' },
    { word: 'PIG', sounds: 'puh ih guh', emoji: '🐷' },
    { word: 'HAT', sounds: 'huh ah tuh', emoji: '🎩' }
  ];

  var STORY_INTROS = [
    'is looking for its magic letter!',
    'wants a snack that starts with',
    'found a treasure door for'
  ];

  var lastKey = '';
  var introIdx = 0;

  function generateRound(stage, rng) {
    var st = Math.max(0, Math.min(2, Number(stage) || 0));
    var r = typeof rng === 'function' ? rng : Math.random;

    if (st === 2) {
      var wordPool = CVC_WORDS.filter(function (w) { return w.word !== lastKey; });
      var targetWord = wordPool[Math.floor(r() * wordPool.length) % wordPool.length];
      lastKey = targetWord.word;

      var otherWords = CVC_WORDS.filter(function (w) { return w.word !== targetWord.word; });
      var wordPicks = [targetWord];
      while (wordPicks.length < 3 && otherWords.length > 0) {
        var wi = Math.floor(r() * otherWords.length) % otherWords.length;
        wordPicks.push(otherWords.splice(wi, 1)[0]);
      }
      wordPicks.sort(function () { return r() - 0.5; });

      return {
        stage: 2,
        mode: 'cvc_picture',
        target: { key: targetWord.word, label: targetWord.emoji, word: targetWord.word, emoji: targetWord.emoji },
        choices: wordPicks.map(function (w) {
          return { key: w.word, label: w.emoji, word: w.word, emoji: w.emoji };
        }),
        displayEmoji: '✨',
        displayHint: targetWord.word,
        voiceClip: 'cvc_' + targetWord.word,
        spokenPrompt: 'Spell it with me! ' + targetWord.sounds + '! That makes ' + targetWord.word + '! Tap the ' + targetWord.word + '!'
      };
    }

    var pool = LETTER_CARDS.filter(function (c) { return c.letter !== lastKey; });
    var target = pool[Math.floor(r() * pool.length) % pool.length];
    lastKey = target.letter;

    var distractors = LETTER_CARDS.filter(function (c) { return c.letter !== target.letter; });
    var picks = [target];
    while (picks.length < 3 && distractors.length > 0) {
      var idx = Math.floor(r() * distractors.length) % distractors.length;
      picks.push(distractors.splice(idx, 1)[0]);
    }
    picks.sort(function () { return r() - 0.5; });

    var intro = STORY_INTROS[introIdx % STORY_INTROS.length];
    introIdx += 1;

    var spoken =
      st === 0
        ? 'Our ' + target.word + ' friend loves the ' + target.sound + ' sound! Tap the letter for ' + target.word + '!'
        : target.word + ' ' + intro + ' Which letter starts ' + target.word + '?';

    return {
      stage: st,
      mode: st === 0 ? 'letter_sound' : 'beginning_letter',
      target: { key: target.letter, label: target.letter, word: target.word, emoji: target.emoji },
      choices: picks.map(function (c) {
        return { key: c.letter, label: c.letter, word: c.word, emoji: c.emoji };
      }),
      displayEmoji: target.emoji,
      displayHint: st === 0 ? target.word + ' (' + target.sound + ')' : target.word,
      voiceClip: 'letter_' + target.letter,
      spokenPrompt: spoken
    };
  }

  function recordAnswer(profile, round, isCorrect) {
    if (!profile) return { promoted: false, demoted: false };
    profile.totalAttempts += 1;
    var k = round && round.target ? round.target.key : '?';
    if (!profile.letterStats[k]) profile.letterStats[k] = { attempts: 0, correct: 0 };
    profile.letterStats[k].attempts += 1;
    if (isCorrect) {
      profile.totalCorrect += 1;
      profile.streak += 1;
      profile.letterStats[k].correct += 1;
    } else {
      profile.streak = 0;
    }
    profile.recentResults.push(Boolean(isCorrect));
    if (profile.recentResults.length > 10) profile.recentResults = profile.recentResults.slice(-10);

    var recent = profile.recentResults;
    var ok = recent.filter(Boolean).length;
    var promoted = false;
    if (recent.length >= 8 && ok / recent.length >= 0.85 && profile.streak >= 5 && profile.stage < 2) {
      profile.stage += 1;
      profile.recentResults = [];
      promoted = true;
    }
    return { promoted: promoted, demoted: false, stage: profile.stage };
  }

  PhonicsGames.Curriculum = {
    LETTER_CARDS: LETTER_CARDS,
    CVC_WORDS: CVC_WORDS,
    generateRound: generateRound,
    recordAnswer: recordAnswer
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
