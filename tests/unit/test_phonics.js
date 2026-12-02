// Run from the repo root: jsc tests/unit/test_phonics.js  or  node tests/run-node.js tests/unit/test_phonics.js
var ROOT = (typeof globalThis.CRITTERS_ROOT === 'string' && globalThis.CRITTERS_ROOT) || '.';
/* Unit checks for Phonics Critters (JavaScriptCore `jsc`) */
var globalThis = this;
load(ROOT + '/js/storage.js');
load(ROOT + '/js/voice.js');
load(ROOT + '/js/mic.js');
load(ROOT + '/js/telemetry.js');
load(ROOT + '/js/curriculum.js');

function assert(cond, msg) {
  if (!cond) throw new Error('Assertion failed: ' + msg);
}

var Storage = PhonicsGames.Storage;
var Curriculum = PhonicsGames.Curriculum;

assert(Curriculum.LETTER_CARDS.length === 26, 'full A-Z alphabet present');
assert(Curriculum.CVC_WORDS.length >= 6, 'CVC words present');

var p = Storage.createDefaultProfile();
for (var s = 0; s <= 2; s++) {
  var r = Curriculum.generateRound(s);
  assert(r && r.target && r.choices.length === 3, 'stage ' + s + ' generates 3 choices');
  assert(r.choices.some(function (c) { return c.key === r.target.key; }), 'target included');
  assert(typeof r.spokenPrompt === 'string' && r.spokenPrompt.length > 0, 'spokenPrompt present');
}

// Mastery promotion from stage 0 -> stage 1 after 8 strong answers
for (var i = 0; i < 8; i++) {
  var q0 = Curriculum.generateRound(p.stage);
  Curriculum.recordAnswer(p, q0, true);
}
assert(p.stage === 1, 'promoted to stage 1 after 8 strong answers');

// Prize Machine & cosmetic accessory unlock
p.coins = 20;
var hatch = Storage.hatchPrizeCritter(p);
assert(hatch.hatched === true && p.unlockedCritters.length === 2, 'Prize Machine hatches critter');
var acc = Storage.unlockNextAccessory(p);
assert(acc.unlocked === true && p.selectedAccessory === 'crown', 'unlocks cosmetic accessory');
assert(typeof PhonicsGames.Mic.isSupported === 'function', 'Mic helper loaded');
assert(PhonicsGames.Mic.matchesTarget('B', { stage: 0, target: { key: 'B', word: 'Bear' } }) === true, 'Mic matches exact letter');
assert(PhonicsGames.Mic.matchesTarget('buh', { stage: 0, target: { key: 'B', word: 'Bear' } }) === true, 'Mic matches letter sound');
assert(PhonicsGames.Mic.matchesTarget('C', { stage: 0, target: { key: 'B', word: 'Bear' } }) === false, 'Mic rejects wrong letter');
assert(PhonicsGames.Mic.matchesTarget('apple', { stage: 0, target: { key: 'P', word: 'Panda' } }) === false, 'Mic rejects unrelated word containing target letter');
assert(PhonicsGames.Mic.matchesTarget('cat', { stage: 1, target: { key: 'CAT', word: 'CAT' } }) === true, 'Mic matches CVC word');
assert(PhonicsGames.Mic.matchesTarget('dog', { stage: 1, target: { key: 'CAT', word: 'CAT' } }) === false, 'Mic rejects wrong CVC word');

// Skill-level struggle analytics in Telemetry
var missRound = { mode: 'sound_blend', target: { key: 'CAT' }, displayHint: 'CAT' };
Curriculum.recordAnswer(p, missRound, false);
PhonicsGames.Telemetry.recordAttempt(p, missRound, false, 'HAT');
var summary = PhonicsGames.Telemetry.buildSkillSummary(p);
assert(summary.needsPractice.some(function (n) { return n.prompt === 'Word CAT' && n.misses >= 1; }), 'tracks missed CVC words');

print('ALL PHONICS UNIT TESTS PASSED!');
