/* Unit checks for Phonics Critters template (JavaScriptCore `jsc`) */
var globalThis = this;
load('/Users/kaathihan/Documents/PhonicsCritters/js/mic.js');
load('/Users/kaathihan/Documents/PhonicsCritters/js/curriculum.js');

function assert(cond, msg) {
  if (!cond) throw new Error('Assertion failed: ' + msg);
}

var r1 = PhonicsGames.Curriculum.generateRound();
assert(r1 && r1.target && r1.choices.length === 3, 'generates 3 choices');
assert(r1.choices.some(function (c) { return c.letter === r1.target.letter; }), 'target included in choices');
assert(typeof r1.spokenPrompt === 'string' && r1.spokenPrompt.length > 0, 'spokenPrompt present');
assert(typeof PhonicsGames.Mic.isSupported === 'function', 'Mic helper loaded');

print('ALL PHONICS UNIT TESTS PASSED!');
