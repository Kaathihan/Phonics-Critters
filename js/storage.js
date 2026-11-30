(function (root) {
  'use strict';

  var PhonicsGames = (root.PhonicsGames = root.PhonicsGames || {});
  var STORAGE_KEY = 'phonics_critters_v1';

  var CRITTER_CATALOG = [
    { id: 'bunny', name: 'Sunny Bunny', emoji: '🐰' },
    { id: 'bear', name: 'Berry Bear', emoji: '🐻' },
    { id: 'kitty', name: 'Mochi Kitty', emoji: '🐱' },
    { id: 'panda', name: 'Bamboo Panda', emoji: '🐼' },
    { id: 'froggy', name: 'Bouncy Froggy', emoji: '🐸' },
    { id: 'lion', name: 'Leo Lion', emoji: '🦁' },
    { id: 'unicorn', name: 'Rainbow Unicorn', emoji: '🦄' },
    { id: 'dragon', name: 'Spark Dragon', emoji: '🐉' }
  ];

  var ACCESSORY_CATALOG = [
    { id: 'none', name: 'No Hat', emoji: '' },
    { id: 'crown', name: 'Golden Crown', emoji: '👑' },
    { id: 'wizard', name: 'Magic Hat', emoji: '🧙' },
    { id: 'sunglasses', name: 'Cool Shades', emoji: '😎' },
    { id: 'party', name: 'Party Hat', emoji: '🎉' },
    { id: 'bowtie', name: 'Cute Bow', emoji: '🎀' }
  ];

  function createDefaultProfile() {
    return {
      version: 1,
      playerName: 'Sprout',
      stage: 0,
      coins: 0,
      streak: 0,
      totalCorrect: 0,
      totalAttempts: 0,
      selectedCritter: 'bunny',
      unlockedCritters: ['bunny'],
      selectedAccessory: 'none',
      unlockedAccessories: ['none'],
      voiceEnabled: true,
      letterStats: {},
      recentResults: []
    };
  }

  function normalizeProfile(raw) {
    var base = createDefaultProfile();
    if (!raw || typeof raw !== 'object') return base;
    base.playerName = typeof raw.playerName === 'string' && raw.playerName.trim() ? raw.playerName.trim().slice(0, 24) : 'Sprout';
    base.stage = Math.max(0, Math.min(2, Number(raw.stage) || 0));
    base.coins = Math.max(0, Math.floor(Number(raw.coins) || 0));
    base.streak = Math.max(0, Math.floor(Number(raw.streak) || 0));
    base.totalCorrect = Math.max(0, Math.floor(Number(raw.totalCorrect) || 0));
    base.totalAttempts = Math.max(0, Math.floor(Number(raw.totalAttempts) || 0));
    base.voiceEnabled = raw.voiceEnabled === undefined ? true : Boolean(raw.voiceEnabled);
    if (Array.isArray(raw.unlockedCritters) && raw.unlockedCritters.length > 0) {
      base.unlockedCritters = raw.unlockedCritters.slice();
    }
    if (typeof raw.selectedCritter === 'string' && base.unlockedCritters.indexOf(raw.selectedCritter) !== -1) {
      base.selectedCritter = raw.selectedCritter;
    }
    if (Array.isArray(raw.unlockedAccessories) && raw.unlockedAccessories.length > 0) {
      base.unlockedAccessories = raw.unlockedAccessories.slice();
    }
    if (typeof raw.selectedAccessory === 'string' && base.unlockedAccessories.indexOf(raw.selectedAccessory) !== -1) {
      base.selectedAccessory = raw.selectedAccessory;
    }
    if (raw.letterStats && typeof raw.letterStats === 'object') {
      base.letterStats = raw.letterStats;
    }
    if (Array.isArray(raw.recentResults)) {
      base.recentResults = raw.recentResults.slice(-10);
    }
    return base;
  }

  function loadProfile() {
    try {
      if (typeof root.localStorage !== 'undefined') {
        var raw = root.localStorage.getItem(STORAGE_KEY);
        if (raw) return normalizeProfile(JSON.parse(raw));
      }
    } catch (_) {}
    return createDefaultProfile();
  }

  function saveProfile(profile) {
    var clean = normalizeProfile(profile);
    try {
      if (typeof root.localStorage !== 'undefined') {
        root.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
      }
    } catch (_) {}
    return clean;
  }

  function getNextPrizeCost(profile) {
    var count = profile && Array.isArray(profile.unlockedCritters) ? profile.unlockedCritters.length : 1;
    return count <= 3 ? 15 : 25;
  }

  function hatchPrizeCritter(profile) {
    var cost = getNextPrizeCost(profile);
    if (!profile || profile.coins < cost) return { hatched: false, reason: 'not-enough-coins' };
    var locked = CRITTER_CATALOG.filter(function (c) {
      return profile.unlockedCritters.indexOf(c.id) === -1;
    });
    if (locked.length === 0) return { hatched: false, reason: 'all-unlocked' };
    profile.coins -= cost;
    var picked = locked[0];
    profile.unlockedCritters.push(picked.id);
    profile.selectedCritter = picked.id;
    return { hatched: true, critter: picked };
  }

  function unlockNextAccessory(profile) {
    if (!profile) return { unlocked: false, accessory: null };
    for (var i = 1; i < ACCESSORY_CATALOG.length; i++) {
      var acc = ACCESSORY_CATALOG[i];
      if (profile.unlockedAccessories.indexOf(acc.id) === -1) {
        profile.unlockedAccessories.push(acc.id);
        profile.selectedAccessory = acc.id;
        return { unlocked: true, accessory: acc };
      }
    }
    return { unlocked: false, accessory: null };
  }

  function getCritterById(id) {
    for (var i = 0; i < CRITTER_CATALOG.length; i++) {
      if (CRITTER_CATALOG[i].id === id) return CRITTER_CATALOG[i];
    }
    return CRITTER_CATALOG[0];
  }

  function getAccessoryById(id) {
    for (var i = 0; i < ACCESSORY_CATALOG.length; i++) {
      if (ACCESSORY_CATALOG[i].id === id) return ACCESSORY_CATALOG[i];
    }
    return ACCESSORY_CATALOG[0];
  }

  PhonicsGames.Storage = {
    STORAGE_KEY: STORAGE_KEY,
    CRITTER_CATALOG: CRITTER_CATALOG,
    ACCESSORY_CATALOG: ACCESSORY_CATALOG,
    createDefaultProfile: createDefaultProfile,
    normalizeProfile: normalizeProfile,
    loadProfile: loadProfile,
    saveProfile: saveProfile,
    getNextPrizeCost: getNextPrizeCost,
    hatchPrizeCritter: hatchPrizeCritter,
    unlockNextAccessory: unlockNextAccessory,
    getCritterById: getCritterById,
    getAccessoryById: getAccessoryById
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
