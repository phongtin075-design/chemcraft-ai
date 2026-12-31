/**
 * =============================================================================
 * VAI TRÒ FILE: game.js (Điểm khởi chạy trung tâm & Bộ điều phối vòng lặp game)
 * - Đóng vai trò "nhạc trưởng" kết nối trạng thái thế giới (src/world.js), dựng hình
 *   (src/renderer.js), điều khiển (src/input.js), hiệu ứng (src/effects.js),
 *   âm thanh (src/audio.js) và các modal giao diện (src/ui_overlays.js).
 * - Quản lý vòng lặp khung hình requestAnimationFrame(frame), lưu/đồng bộ tiến trình
 *   (persistProgress) và cung cấp chế độ tự khởi động độc lập (scheduleStandaloneBoot)
 *   khi chạy qua localhost ngoài nền tảng gốc.
 * =============================================================================
 */


import { CHEMICALS } from './src/chemistry.js';
import { buyOrEquipSkin, buyRareChemical, buySpeedPotion, buyMedkit, upgradeBuilding } from './src/skins.js';
import { initVirtualKeyboard } from './src/virtual_keyboard.js';
import { createMusicController } from './src/audio.js';
import {
  DEFAULT_CONFIG,
  normalizeConfig,
  createWorldState,
  returnToStart,
  respawnPlayer,
  stepWorld,
  stepLabBenchAnim,
  selectChemicalForSlot,
  adjustSlotCount,
  clearSlot,
  cycleReactionCondition,
  triggerReaction,
  startRace,
  setLevel,
  loadProgressIntoState,
  exportProgressFromState,
  depositToHome,
  withdrawFromHome,
  enterBuilding,
  exitBuilding,
  interactInteriorStation,
  useBandage,
  attackMonsters,
  renameCharacter,
  setCharacterGender,
  craftChemBomb,
  throwChemBomb,
  mineNearbyOre,
  startVersusMode,
  triggerVersusReaction,
  versusAttack,
  selectVersusChemical,
  clearVersusSlot,
  cycleVersusCondition,
  openTreasureChest,
  submitTreasurePassword,
  startClassroomSession,
} from './src/world.js';
import {
  createEffectsState,
  spawnReactionEffect,
  spawnPickupEffect,
  spawnPourParticles,
  spawnLevelUpFireworks,
  stepEffects,
} from './src/effects.js';
import { renderFrame } from './src/renderer.js';
import { createInputController } from './src/input.js';
import { UI_RECTS } from './src/layout.js';
import { getLevelProgress } from './src/progression.js';
import { publishStudentScore } from './src/global_leaderboard_sync.js';
import {
  setupHomeOverlay,
  setupAuthOverlay,
  setupAiOverlay,
  setupLeaderboardOverlay,
  setupLibraryOverlay,
  setupChestOverlay,
  setupClassroomOverlays,
  recordClassroomResult,
  saveAccountProgress,
  hydrateCloudAccounts,
  pushCloudSnapshot,
  saveAutoUser,
  loadAutoUser,
  getSavedAccount,
  saveDeviceProgress,
  loadDeviceProgress,
} from './src/ui_overlays.js';

let activeCleanup = null;
let hasRunBeenCalled = false;

function loadSprites() {
  const keys = [
    'player_sprite', 'player_female_sprite', 'monster_sprite', 'tree_sprite', 'house_sprite', 'flask_sprite',
    'pine_tree_sprite', 'oak_tree_sprite', 'blossom_tree_sprite',
    'lab_building_sprite', 'school_library_sprite', 'medic_building_sprite',
    'skin_bunny_sprite', 'skin_cat_sprite', 'skin_frog_sprite', 'skin_wizard_sprite', 'skin_panda_sprite', 'skin_royal_sprite',
    'skin_fox_sprite', 'skin_dino_sprite', 'skin_unicorn_sprite', 'skin_cyber_sprite',
  ];
  const sprites = {};
  for (const key of keys) {
    const asset = lib.getAsset(key);
    if (asset && asset.url) {
      const img = new Image();
      img.src = asset.url;
      sprites[key] = img;
    }
  }
  return sprites;
}

function ensureConfigDefaults() {
  if (!window.gameConfig || typeof window.gameConfig !== 'object') {
    window.gameConfig = {};
  }
  const normalized = normalizeConfig(window.gameConfig);
  if (!Number.isFinite(window.gameConfig.moveSpeed)) {
    window.gameConfig.moveSpeed = normalized.moveSpeed;
  }
  if (!Number.isFinite(window.gameConfig.gatherRadius)) {
    window.gameConfig.gatherRadius = normalized.gatherRadius;
  }
  if (!window.gameConfig.playerStart) {
    window.gameConfig.playerStart = { ...normalized.playerStart };
  }
  if (!Array.isArray(window.gameConfig.nodes) || window.gameConfig.nodes.length === 0) {
    window.gameConfig.nodes = DEFAULT_CONFIG.nodes.map((n) => ({ ...n }));
  }
}

function run(mode) {
  hasRunBeenCalled = true;
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  ensureConfigDefaults();

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const currentMode = mode === 'edit' ? 'edit' : 'play';

  const sprites = loadSprites();
  let state = createWorldState(window.gameConfig);
  let classroomMistakes = [];
  const effects = createEffectsState();

  function persistProgress() {
    if (state.versusMode) return;
    const progress = exportProgressFromState(state);
    saveDeviceProgress(progress);
    saveAccountProgress(state.nickname, progress);
    pushCloudSnapshot(state.nickname, progress);
  }

  initVirtualKeyboard();
  const music = createMusicController((id) => lib.getAssetUrl?.(id) || lib.getAsset?.(id)?.url);
  state.musicMuted = music.isMuted();

  const startMusicOnce = () => music.startOnGesture();
  window.addEventListener('pointerdown', startMusicOnce, { passive: true });
  window.addEventListener('keydown', startMusicOnce, { passive: true });

  const aiOverlay = setupAiOverlay({
    getState: () => state,
    onClose: () => {
      state.aiOpen = false;
    },
  });

  const leaderboardOverlay = setupLeaderboardOverlay({
    getState: () => state,
    onRenameCharacter: (newName) => {
      const res = renameCharacter(state, newName);
      if (res.ok) {
        persistProgress();
        return true;
      }
      return false;
    },
    onChangeGender: (gender) => {
      setCharacterGender(state, gender);
      persistProgress();
    },
    onClose: () => {
      state.leaderboardOpen = false;
    },
  });

  const libraryOverlay = setupLibraryOverlay({
    onClose: () => {
      state.libraryOpen = false;
    },
  });

  const chestOverlay = setupChestOverlay({
    onSubmitPassword: (ans) => {
      const activeQuestion = state.activeChest?.question;
      const res = submitTreasurePassword(state, ans);
      if (res.ok) {
        persistProgress();
      } else if (state.classroomSession && activeQuestion) {
        // Record incorrect theory answers for the teacher's room report only.
        // This does not affect score, rewards, attempts, or question selection.
        const expected = Array.isArray(activeQuestion.acceptedAnswers)
          ? activeQuestion.acceptedAnswers[0]
          : '';
        classroomMistakes.push({
          type: 'wrong_theory',
          questionId: activeQuestion.id || '',
          title: `Câu hỏi lý thuyết: ${activeQuestion.questionVi || 'Câu hỏi không có nội dung'}`,
          detail: `Học sinh trả lời: “${String(ans || '').trim() || '(để trống)'}”. Đáp án được chấp nhận: “${expected || 'xem ngân hàng câu hỏi'}”. ${activeQuestion.hintVi ? `Chủ đề: ${activeQuestion.hintVi}` : ''}`,
          timestamp: Date.now(),
        });
      }
      return res;
    },
    onClose: () => {
      state.activeChest = null;
    },
  });

  const classroomOverlays = setupClassroomOverlays({
    onEnterStudentRoom: (session) => {
      classroomMistakes = [];
      homeOverlay.close();
      state = createWorldState(window.gameConfig);
      startClassroomSession(state, session);
    },
    onCloseModal: () => {
      state.classroomModalOpen = false;
    },
  });

  let homeOverlay = null;

  function enterGameWithAccount(account) {
    state = createWorldState(window.gameConfig);
    state.homeScreenOpen = false;
    state.authOpen = false;
    loadProgressIntoState(state, account.progress, account.nickname);
    state.className = account.className || 'Chưa cập nhật';
    state.banner = {
      equation: `Xin chào, ${state.characterName || account.nickname}!`,
      phenomenonVi: `Level ${state.level} · Đã tự động tải tiến trình của bạn`,
      color: '#38bdf8',
      timer: 3.4,
      maxTimer: 3.4,
      isSuccess: true,
    };
  }

  const authOverlay = setupAuthOverlay({
    onAuthenticated: (account) => {
      enterGameWithAccount(account);
    },
    onBack: () => {
      state.authOpen = false;
      state.homeScreenOpen = true;
      homeOverlay.open();
    },
  });

  homeOverlay = setupHomeOverlay({
    onResume: () => {
      state.homeScreenOpen = false;
      const autoNick = loadAutoUser();
      const savedAcc = getSavedAccount(autoNick);
      if (savedAcc) {
        enterGameWithAccount(savedAcc);
        return;
      }
      const devProg = loadDeviceProgress();
      if (devProg) {
        state = createWorldState(window.gameConfig);
        loadProgressIntoState(state, devProg);
        state.homeScreenOpen = false;
        state.authOpen = false;
        return;
      }
      state.authOpen = true;
      authOverlay.open();
    },
    onPlay: () => {
      state.homeScreenOpen = false;
      const autoNick = loadAutoUser();
      const savedAcc = getSavedAccount(autoNick);
      if (savedAcc) {
        enterGameWithAccount(savedAcc);
        return;
      }
      state.authOpen = true;
      authOverlay.open();
    },
    onPlay2P: () => {
      state = createWorldState(window.gameConfig);
      startVersusMode(state);
    },
    onOpenTeacher: () => {
      state.classroomModalOpen = true;
      classroomOverlays.openTeacher();
    },
    onOpenStudentRoom: () => {
      state.classroomModalOpen = true;
      classroomOverlays.openStudentRoom();
    },
    onOpenRoomBoard: () => {
      state.classroomModalOpen = true;
      classroomOverlays.openRoomBoard();
    },
  });

  if (currentMode === 'play') {
    state.homeScreenOpen = true;
    state.authOpen = false;
    homeOverlay.open();
    authOverlay.close();
    hydrateCloudAccounts();
  } else {
    state.homeScreenOpen = false;
    state.authOpen = false;
    homeOverlay.close();
    authOverlay.close();
    aiOverlay.close();
  }

  lib.showGameParameters({
    name: 'Chemcraft AI',
    params: {
      'Tốc độ di chuyển': {
        key: 'moveSpeed',
        type: 'slider',
        min: 140,
        max: 450,
        step: 10,
        onChange: (val) => {
          window.gameConfig.moveSpeed = val;
          state.config.moveSpeed = val;
        },
      },
      'Phạm vi thu thập': {
        key: 'gatherRadius',
        type: 'slider',
        min: 44,
        max: 110,
        step: 4,
        onChange: (val) => {
          window.gameConfig.gatherRadius = val;
          state.config.gatherRadius = val;
        },
      },
    },
  });

  const input = createInputController(canvas, {
    getMode: () => currentMode,
    getState: () => state,
    isLevelComplete: () => getLevelProgress(state.unlockedReactions, state.level).isComplete,
    onStartRace: () => {
      startRace(state);
      lib.haptics.play('success');
    },
    onToggleBigMap: (forceOpen) => {
      state.bigMapOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.bigMapOpen;
      lib.haptics.play('tick');
    },
    onToggleHelp: (forceOpen) => {
      state.helpOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.helpOpen;
      lib.haptics.play('tick');
    },
    onReturnToStart: () => {
      if (returnToStart(state)) {
        persistProgress();
        lib.haptics.play('tap');
      }
    },
    onToggleMusic: () => {
      state.musicMuted = music.toggleMute();
      lib.haptics.play('tick');
    },
    onToggleShop: (forceOpen) => {
      state.shopOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.shopOpen;
      state.shopScrollY = 0;
      lib.haptics.play('tick');
    },
    onSwitchShopTab: (tab) => {
      state.shopTab = tab;
      state.shopScrollY = 0;
      lib.haptics.play('tick');
    },
    onBuyRareChemical: (chemId) => {
      const res = buyRareChemical(state, chemId);
      const chem = CHEMICALS[chemId];
      if (res.ok) {
        persistProgress();
        state.banner = {
          equation: `ĐÃ MUA HÓA CHẤT: ${chem?.formula || chemId} (+1)`,
          phenomenonVi: `Đã trừ ${res.item.price} Xu và lưu vào Kho đồ!`,
          color: '#38bdf8',
          timer: 2.6,
          maxTimer: 2.6,
          isSuccess: true,
        };
        lib.haptics.play('success');
      } else if (res.action === 'insufficient') {
        state.banner = {
          equation: `CHƯA ĐỦ XU (${state.coins || 0}/${res.item.price} Xu)`,
          phenomenonVi: 'Hãy làm nhiệm vụ phản ứng & mở rương để tích Xu!',
          color: '#f97316',
          timer: 2.6,
          maxTimer: 2.6,
          isSuccess: false,
        };
        lib.haptics.play('warning');
      }
    },
    onUpgradeBuilding: (buildingId) => {
      const res = upgradeBuilding(state, buildingId);
      if (res.ok) {
        persistProgress();
        state.banner = {
          equation: `🏛️ NÂNG CẤP ${res.building.nameVi.toUpperCase()} → LV.${res.level}!`,
          phenomenonVi: `${res.building.perkVi} (-${res.cost} Xu)`,
          color: res.building.accentColor,
          timer: 3.0,
          maxTimer: 3.0,
          isSuccess: true,
        };
        lib.haptics.play('success');
      } else if (res.action === 'insufficient') {
        state.banner = {
          equation: `CHƯA ĐỦ XU (${state.coins || 0}/${res.cost} Xu)`,
          phenomenonVi: 'Hãy mở Rương kho báu hoặc làm nhiệm vụ để tích thêm Xu!',
          color: '#f97316',
          timer: 2.5,
          maxTimer: 2.5,
          isSuccess: false,
        };
        lib.haptics.play('warning');
      }
    },
    onBuyMedkit: () => {
      const res = buyMedkit(state);
      if (res.ok) {
        persistProgress();
        state.banner = {
          equation: `🩹 ĐÃ MUA BĂNG CỨU THƯƠNG (+1 · ${res.bandages} băng)`,
          phenomenonVi: `Hồi +35 HP ngay! (-${res.price} Xu)`,
          color: '#ef4444',
          timer: 2.8,
          maxTimer: 2.8,
          isSuccess: true,
        };
        lib.haptics.play('success');
      } else {
        state.banner = {
          equation: `CHƯA ĐỦ XU (${state.coins || 0}/${res.price} Xu)`,
          phenomenonVi: 'Túi Băng Cứu Thương giá 6 Xu!',
          color: '#f97316',
          timer: 2.5,
          maxTimer: 2.5,
          isSuccess: false,
        };
        lib.haptics.play('warning');
      }
    },
    onBuySpeedPotion: () => {
      const res = buySpeedPotion(state);
      if (res.ok) {
        persistProgress();
        state.banner = {
          equation: '⚡ ĐÃ UỐNG THUỐC TỐC CHẠY (+45% TỐC ĐỘ)',
          phenomenonVi: `Chạy siêu nhanh trong ${res.duration} giây! (-${res.price} Xu)`,
          color: '#0ea5e9',
          timer: 3.0,
          maxTimer: 3.0,
          isSuccess: true,
        };
        lib.haptics.play('success');
      } else {
        state.banner = {
          equation: `CHƯA ĐỦ XU (${state.coins || 0}/${res.price} Xu)`,
          phenomenonVi: 'Thuốc Tốc Chạy tại Trạm Y Tế giá 8 Xu!',
          color: '#f97316',
          timer: 2.5,
          maxTimer: 2.5,
          isSuccess: false,
        };
        lib.haptics.play('warning');
      }
    },
    onBuyOrEquipSkin: (skinId) => {
      const res = buyOrEquipSkin(state, skinId);
      if (res.ok) {
        persistProgress();
        state.banner = {
          equation: res.action === 'bought' ? `ĐÃ MUA SKIN: ${res.skin.emoji} ${res.skin.nameVi}` : `ĐANG MẶC: ${res.skin.emoji} ${res.skin.nameVi}`,
          phenomenonVi: res.action === 'bought' ? `Đã trừ ${res.skin.price} Xu và trang bị ngay!` : 'Nhân vật đã đổi diện mạo mới siêu cute!',
          color: res.skin.badgeColor,
          timer: 2.6,
          maxTimer: 2.6,
          isSuccess: true,
        };
        lib.haptics.play('success');
      } else if (res.action === 'insufficient') {
        state.banner = {
          equation: `CHƯA ĐỦ XU (${state.coins || 0}/${res.skin.price} Xu)`,
          phenomenonVi: 'Hãy mở Rương kho báu hoặc làm nhiệm vụ để tích thêm Xu nhé!',
          color: '#f97316',
          timer: 2.6,
          maxTimer: 2.6,
          isSuccess: false,
        };
        lib.haptics.play('warning');
      }
    },
    onToggleFullscreen: () => {
      const el = document.documentElement;
      const reqFs = el.requestFullscreen || el.webkitRequestFullscreen;
      const exitFs = document.exitFullscreen || document.webkitExitFullscreen;
      try {
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
          if (reqFs) {
            const p = reqFs.call(el);
            if (p && typeof p.catch === 'function') {
              p.catch(() => {
                state.banner = {
                  equation: 'TRÌNH DUYỆT ĐANG KHÓA FULLSCREEN TRONG KHUNG NÀY',
                  phenomenonVi: 'Hãy bấm phím F11 (hoặc mở trang chơi game) để phóng to toàn màn hình!',
                  color: '#38bdf8',
                  timer: 3.8,
                  maxTimer: 3.8,
                  isSuccess: false,
                };
              });
            }
          }
        } else if (exitFs) {
          exitFs.call(document)?.catch?.(() => {});
        }
      } catch {
        state.banner = {
          equation: 'NHẤN F11 ĐỂ PHÓNG TO TOÀN MÀN HÌNH',
          phenomenonVi: 'Khung xem trước không cho phép tự động bật Fullscreen.',
          color: '#38bdf8',
          timer: 3.5,
          maxTimer: 3.5,
          isSuccess: false,
        };
      }
      lib.haptics.play('tick');
    },
    onToggleLabBench: (forceOpen) => {
      state.labBenchOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.labBenchOpen;
      lib.haptics.play('tick');
    },
    onLabToggleLamp: () => {
      state.lampOn = !state.lampOn;
      lib.haptics.play('tick');
    },
    onLabToggleCatalyst: (cat) => {
      state.catalyst = state.catalyst === cat ? 'none' : cat;
      lib.haptics.play('tick');
    },
    onLabToggleStir: () => {
      state.stirred = !state.stirred;
      lib.haptics.play('tick');
    },
    onLabToggleGasTube: () => {
      state.labGasTubeOn = !state.labGasTubeOn;
      lib.haptics.play('tick');
    },
    onLabAdjustCount: (slotIndex, delta) => {
      if (adjustSlotCount(state, slotIndex, delta)) {
        state.labResultFeedback = null;
        lib.haptics.play('tick');
      }
    },
    onLabClearFlask: () => {
      clearSlot(state, 0);
      clearSlot(state, 1);
      state.flask = { timer: 0, liquidColor: null, fromColor: null, effectType: null, thermalType: 'none' };
      state.labPourAnim = null;
      state.labResultFeedback = null;
      lib.haptics.play('tick');
    },
    onLabPourChemical: (chemId) => {
      const chem = CHEMICALS[chemId];
      if (!chem) return;
      if ((state.inventory[chemId] || 0) <= 0) {
        state.banner = { title: 'Chưa có chất này!', sub: `Hãy thu thập ${chem.formula} ngoài bản đồ hoặc Thư viện!`, timer: 2.2, color: '#ef4444' };
        lib.haptics.play('thud');
        return;
      }
      if (state.slots[0] && state.slots[1]) {
        clearSlot(state, 1);
      }
      if (selectChemicalForSlot(state, chemId)) {
        state.labPourAnim = { timer: 0.75, color: chem.color, formula: chem.formula };
        state.labResultFeedback = null;
        state.flaskFlashTimer = 0.35;
        spawnPourParticles(effects, 550, 265, chem.color, Math.random, 'lab');
        if (state.flask) state.flask.keepResult = false;
        lib.haptics.play('tap');
      }
    },
    onSelectChemical: (chemId) => {
      if (selectChemicalForSlot(state, chemId)) {
        lib.haptics.play('tick');
        if (state.slots[0] && state.slots[1]) {
          state.inventoryOpen = false;
        }
      }
    },
    onInspectChemical: (chemId) => {
      state.selectedChemInfo = chemId;
      if (!state.tutorialDone && state.tutorialStep === 1) {
        state.tutorialStep = 2;
      }
      lib.haptics.play('tick');
    },
    onCycleCondition: () => {
      cycleReactionCondition(state);
      lib.haptics.play('tick');
    },
    onSkipTutorial: () => {
      state.tutorialDone = true;
      state.tutorialStep = 4;
      persistProgress();
      lib.haptics.play('tap');
    },
    onClearSlot: (slotIndex) => {
      if (clearSlot(state, slotIndex)) {
        lib.haptics.play('tick');
      }
    },
    onToggleInventory: (forceOpen) => {
      state.inventoryOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.inventoryOpen;
      if (state.inventoryOpen) {
        state.notebookOpen = false;
        state.homeOpen = false;
      }
      lib.haptics.play('tick');
    },
    onSwitchInventoryTab: (tab) => {
      state.inventoryTab = tab;
      state.inventoryScrollY = 0;
      lib.haptics.play('tick');
    },
    onToggleHome: (forceOpen) => {
      state.homeOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.homeOpen;
      if (state.homeOpen) {
        state.inventoryOpen = false;
        state.notebookOpen = false;
      }
      lib.haptics.play('tick');
    },
    onSwitchHomeTab: (tab) => {
      state.homeTab = tab;
      lib.haptics.play('tick');
    },
    onHomeItemAction: (chemId) => {
      const ok = state.homeTab === 'deposit'
        ? depositToHome(state, chemId, 1)
        : withdrawFromHome(state, chemId, 1);
      if (ok) {
        persistProgress();
        lib.haptics.play('tap');
      }
    },
    onEnterBuilding: (buildingId) => {
      if (enterBuilding(state, buildingId)) {
        lib.haptics.play('tap');
      }
    },
    onExitBuilding: () => {
      if (exitBuilding(state)) {
        lib.haptics.play('tap');
      }
    },
    onInteractStation: () => {
      const res = interactInteriorStation(state);
      if (res.ok) {
        lib.haptics.play('success');
        if (res.type === 'lab_bench') {
          state.labBenchOpen = true;
        } else if (res.type === 'library_books') {
          libraryOverlay.open();
        }
      }
    },
    onOpenChest: () => {
      if (!state.nearChest) return;
      const opened = openTreasureChest(state, state.nearChest);
      if (opened) {
        chestOverlay.open(opened.question);
        lib.haptics.play('tap');
      }
    },
    onAttack: () => {
      const res = attackMonsters(state);
      if (state.hasWeapon && !state.currentInterior) {
        lib.haptics.play(res.hit ? 'thud' : 'tick');
      }
    },
    onUseBandage: () => {
      if (useBandage(state)) {
        lib.haptics.play('success');
      }
    },
    onCraftBomb: (chemId) => {
      if (craftChemBomb(state, chemId)) {
        persistProgress();
        lib.haptics.play('success');
      }
    },
    onThrowBomb: () => {
      const ok = throwChemBomb(state, (bx, by) => {
        spawnReactionEffect(effects, bx, by, { effectType: 'gas_fire', primaryColor: '#bef264' });
        lib.haptics.play('thud');
      });
      if (ok) lib.haptics.play('tap');
    },
    onMineOre: () => {
      const res = mineNearbyOre(state);
      if (res.hit) {
        spawnPickupEffect(effects, res.node.x, res.node.y, res.chem.color);
        lib.haptics.play(res.broken ? 'success' : 'tap');
      }
    },
    onVersusSelect: (playerNum, chemId) => {
      if (selectVersusChemical(state, playerNum, chemId)) {
        lib.haptics.play('tick');
        const slots = playerNum === 2 ? state.p2.slots : state.slots;
        if (slots[0] && slots[1]) {
          if (playerNum === 2) state.p2.bagOpen = false;
          else state.p1VersusBagOpen = false;
        }
      }
    },
    onVersusClear: (playerNum, idx) => {
      if (clearVersusSlot(state, playerNum, idx)) lib.haptics.play('tick');
    },
    onVersusCycleCond: (playerNum) => {
      cycleVersusCondition(state, playerNum);
      lib.haptics.play('tick');
    },
    onVersusToggleBag: (playerNum) => {
      if (playerNum === 2) state.p2.bagOpen = !state.p2.bagOpen;
      else state.p1VersusBagOpen = !state.p1VersusBagOpen;
      lib.haptics.play('tick');
    },
    onVersusReact: (playerNum) => {
      const res = triggerVersusReaction(state, playerNum);
      if (res.ok) {
        const actor = playerNum === 2 ? state.p2 : state.player;
        spawnReactionEffect(effects, actor.x, actor.y - 16, res.reaction, Math.random, 'world');
        lib.haptics.play('success');
      } else {
        lib.haptics.play('warning');
      }
    },
    onVersusAttack: (attackerNum) => {
      const hit = versusAttack(state, attackerNum);
      lib.haptics.play(hit ? 'thud' : 'tick');
    },
    onVersusReplay: () => {
      state = createWorldState(window.gameConfig);
      startVersusMode(state);
      lib.haptics.play('success');
    },
    onToggleNotebook: (forceOpen) => {
      state.notebookOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.notebookOpen;
      if (state.notebookOpen) {
        state.inventoryOpen = false;
        state.homeOpen = false;
      }
      lib.haptics.play('tick');
    },
    onSwitchNotebookTab: (lvl) => {
      state.notebookTab = lvl;
      state.notebookScrollY = 0;
      lib.haptics.play('tick');
    },
    onSwitchLevel: (lvl) => {
      const prev = state.level;
      if (setLevel(state, lvl)) {
        state.notebookOpen = false;
        persistProgress();
        if (lvl > prev) spawnLevelUpFireworks(effects);
        lib.haptics.play('success');
        state.banner = {
          equation: `CHUYỂN SANG LEVEL ${lvl} (LỚP ${lvl + 9})`,
          phenomenonVi: 'Khám phá các phản ứng hóa học mới!',
          color: '#10b981',
          timer: 3.0,
          maxTimer: 3.0,
          isSuccess: true,
        };
      } else {
        lib.haptics.play('warning');
      }
    },
    onTryNextLevel: () => {
      const prog = getLevelProgress(state.unlockedReactions, state.level);
      if (prog.isComplete && state.level < 5 && setLevel(state, state.level + 1)) {
        persistProgress();
        spawnLevelUpFireworks(effects);
        lib.haptics.play('success');
        state.banner = {
          equation: `CHÚC MỪNG! ĐÃ LÊN LEVEL ${state.level}`,
          phenomenonVi: 'Tiếp tục thu thập & ôn tập chương mới Hóa học 12!',
          color: '#10b981',
          timer: 3.4,
          maxTimer: 3.4,
          isSuccess: true,
        };
        return true;
      }
      return false;
    },
    onOpenAi: () => {
      state.aiOpen = true;
      aiOverlay.open();
      lib.haptics.play('tick');
    },
    onOpenLeaderboard: () => {
      state.leaderboardOpen = true;
      leaderboardOverlay.open();
      lib.haptics.play('tick');
    },
    onLogout: () => {
      persistProgress();
      saveAutoUser('');
      pushCloudSnapshot('', null);
      state = createWorldState(window.gameConfig);
      state.homeScreenOpen = true;
      state.authOpen = false;
      aiOverlay.close();
      leaderboardOverlay.close();
      authOverlay.close();
      homeOverlay.open();
      lib.haptics.play('tap');
    },
    onSubmitClassroomTurn: async () => {
      if (!state.classroomSession) return;
      const sess = state.classroomSession;
      const submittedScore = Number.isFinite(Number(state.score)) ? Math.max(0, Math.round(Number(state.score))) : 0;
      const durationSec = Math.max(1, Math.round((Date.now() - sess.startTimeMs) / 100) / 10);
      const res = await recordClassroomResult({
        roomCode: sess.roomCode,
        studentKey: sess.studentKey,
        score: submittedScore,
        durationSec,
        mistakes: classroomMistakes,
      });
      classroomMistakes = [];
      const notice = res.ok
        ? `Đã nộp bài! ${sess.fullName}: ${submittedScore} điểm (${durationSec}s)${res.cloudSync?.ok ? ' · Đã đồng bộ bảng điểm.' : ` · ${res.cloudSync?.messageVi || 'Chưa đồng bộ được Firebase; điểm vẫn được lưu trên máy này.'}`}`
        : res.errorVi;
      state = createWorldState(window.gameConfig);
      state.homeScreenOpen = true;
      state.classroomModalOpen = true;
      homeOverlay.open();
      classroomOverlays.openRoomBoard(sess.roomCode, notice);
      lib.haptics.play(res.ok ? 'success' : 'error');
    },
    onRespawn: () => {
      respawnPlayer(state);
      lib.haptics.play('success');
    },
    onTriggerReaction: () => {
      const attemptedSlots = [...(state.slots || [])];
      const attemptedCounts = [...(state.slotCounts || [1, 1])];
      const attemptedCondition = state.reactionCondition || 'normal';
      const result = triggerReaction(state);
      if (state.classroomSession && !result.incomplete && !result.labRequired && attemptedSlots[0] && attemptedSlots[1] && !result.ok) {
        const [a, b] = attemptedSlots;
        const formulaA = CHEMICALS[a]?.formula || a;
        const formulaB = CHEMICALS[b]?.formula || b;
        const pair = `${formulaA} + ${formulaB}`;
        if (result.wrongCondition) {
          classroomMistakes.push({ type: 'wrong_condition', title: `Nhầm điều kiện: ${pair}`, detail: `Đã chọn điều kiện “${attemptedCondition}”; cần điều kiện “${result.requiredCondition || 'theo dữ liệu phản ứng'}”.`, timestamp: Date.now() });
        } else if (result.wrongRatio) {
          classroomMistakes.push({ type: 'wrong_ratio', title: `Sai tỉ lệ: ${pair}`, detail: `Học sinh chọn ${attemptedCounts[0] || 1}:${attemptedCounts[1] || 1}; tỉ lệ yêu cầu ${result.requiredRatio?.[0] || '?'}:${result.requiredRatio?.[1] || '?'}.`, timestamp: Date.now() });
        } else {
          classroomMistakes.push({ type: 'wrong_pair', title: `Chọn cặp chất không phản ứng: ${pair}`, detail: `Học sinh đã thử cho ${pair} phản ứng nhưng dữ liệu game không ghi nhận phản ứng phù hợp.`, timestamp: Date.now() });
        }
      }
      if (result.incomplete || result.labRequired || result.wrongCondition || result.wrongRatio) {
        if (result.labRequired || result.wrongCondition || result.wrongRatio) {
          lib.haptics.play('warning');
        }
        return;
      }
      const flaskNeckX = UI_RECTS.flask.x + UI_RECTS.flask.w / 2;
      const flaskNeckY = UI_RECTS.flask.y + 18;
      if (result.ok) {
        spawnReactionEffect(effects, state.player.x, state.player.y - 16, result.reaction, Math.random, 'world');
        spawnReactionEffect(effects, flaskNeckX, flaskNeckY, result.reaction, Math.random, 'flask');
        if (state.labBenchOpen) {
          spawnReactionEffect(effects, 550, 265, result.reaction, Math.random, 'lab');
        }
        persistProgress(result.raceCompletedTimeSec);
        if (state.nickname && !state.versusMode && !state.classroomMode) {
          publishStudentScore({ nickname: state.nickname, className: state.className, score: state.score })
            .catch((error) => console.warn('Không đồng bộ được điểm BXH toàn hệ thống:', error));
        }
        Promise.resolve(lib.addPlayerScoreToLeaderboard?.(state.score)).catch(() => {});
        lib.haptics.play('success');
      } else {
        spawnReactionEffect(effects, state.player.x, state.player.y - 16, null, Math.random, 'world');
        spawnReactionEffect(effects, flaskNeckX, flaskNeckY, null, Math.random, 'flask');
        lib.haptics.play('tap');
      }
    },
    onEditDrag: (target, x, y) => {
      if (target.type === 'player') {
        state.player.x = x;
        state.player.y = y;
        window.gameConfig.playerStart = { x, y };
      } else if (target.type === 'node' && state.nodes[target.index]) {
        state.nodes[target.index].x = x;
        state.nodes[target.index].y = y;
        if (window.gameConfig.nodes[target.index]) {
          window.gameConfig.nodes[target.index].x = x;
          window.gameConfig.nodes[target.index].y = y;
        }
      }
    },
  });

  let rafId = 0;
  let lastTime = performance.now();

  function frame(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.11);
    lastTime = now;

    if (currentMode === 'play') {
      if (state.labBenchOpen) {
        stepLabBenchAnim(state, dt);
        stepEffects(effects, dt);
      }
      const { gathered, hitByMonster } = stepWorld(state, input.getMoveInput(), dt, input.getMoveInputP2());
      for (const item of gathered) {
        spawnPickupEffect(effects, item.node.x, item.node.y, item.chem.color);
        lib.haptics.play('tap');
      }
      if (gathered.length > 0) {
        persistProgress();
      }
      if (hitByMonster) {
        lib.haptics.play('thud');
      }
      stepEffects(effects, dt);
    }

    renderFrame(ctx, state, effects, input.uiState, currentMode, sprites);
    rafId = requestAnimationFrame(frame);
  }

  rafId = requestAnimationFrame(frame);

  activeCleanup = () => {
    cancelAnimationFrame(rafId);
    input.destroy();
    homeOverlay.close();
    authOverlay.close();
    aiOverlay.close();
    leaderboardOverlay.close();
    libraryOverlay.close();
    chestOverlay.close();
    classroomOverlays.closeAll();
  };
}

window.run = run;

// Tự động khởi chạy trên trình duyệt web (Netlify / localhost)
function scheduleStandaloneBoot() {
  setTimeout(async () => {
    if (hasRunBeenCalled || typeof window.lib !== 'undefined') return;
    let assets = {};
    let cfg = {};
    try {
      const [aRes, cRes] = await Promise.all([
        fetch('./asset_map.json').catch(() => null),
        fetch('./game_config.json').catch(() => null),
      ]);
      if (aRes && aRes.ok) assets = await aRes.json();
      if (cRes && cRes.ok) cfg = await cRes.json();
    } catch {
      // ignore
    }
    const fallbackAssets = {
      player_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/9d8710deb09f469e9d965baf0c9500ee.webp', type: 'image' },
      player_female_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/add4283275a543f0988cb818992e15ce.webp', type: 'image' },
      monster_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/eafb79da02f24c4b928797514fa8bb2d.webp', type: 'image' },
      tree_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/f257c7a07f2b408db578159c36252ba0.webp', type: 'image' },
      pine_tree_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/58a5a9d6434f40b19c1ec1eef4dd2eac.webp', type: 'image' },
      oak_tree_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/fb6188fa5fc14afe891f8cc23a8ce873.webp', type: 'image' },
      blossom_tree_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/344217dbe09c484b9ab4ba6177784749.webp', type: 'image' },
      house_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/704f927a41164bb1bd668238ca2d7372.webp', type: 'image' },
      lab_building_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/3f4e904ab75d4567a046018d052fbf24.webp', type: 'image' },
      school_library_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/1a8b4fb908ff496a93372e9086620fad.webp', type: 'image' },
      medic_building_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/d50ddfc8bada452da3b6ea6d48ccf7db.webp', type: 'image' },
      flask_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/96689d42074f483c88032395f2f17b99.webp', type: 'image' },
      skin_bunny_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/708e0e1fec9e49fcb247b6a681e242b1.webp', type: 'image' },
      skin_cat_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/9c95ce28624e497c8c70c2f3d972a771.webp', type: 'image' },
      skin_frog_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/ec158d038ca34beabfe3f20ebfabf87d.webp', type: 'image' },
      skin_wizard_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/c6c58e2edf0c422d92fa14c1cc0f7069.webp', type: 'image' },
      skin_panda_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/fd5b1040cda44cfe9bf3be4f1fd08cb6.webp', type: 'image' },
      skin_royal_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/27ae72e3fecb4217a5aad34c0d109b9f.webp', type: 'image' },
      skin_fox_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/a51a5a2f955f47c48502f882fbbcd9a8.webp', type: 'image' },
      skin_dino_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/cc2ba2939fc44182bf8aeab808845ecd.webp', type: 'image' },
      skin_unicorn_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/74209884a1b1489281abb747598efa79.webp', type: 'image' },
      skin_cyber_sprite: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/images/be0ad138f4c34f9f99757ad983a70ccf.webp', type: 'image' },
      bgm_cheerful: { url: 'https://d2oir5eh8rty2e.cloudfront.net/assets/sounds/uploaded/b36071d9af244e47937a59d943426ccf.mp3', type: 'audio' },
    };
    assets = { ...fallbackAssets, ...assets };
    window.gameConfig = cfg;
    window.mode = 'play';
    window.lib = {
      getAsset: (id) => assets[id],
      getAssetUrl: (id) => assets[id]?.url || '',
      log: (msg) => console.log(msg),
      showGameParameters: () => {},
      haptics: { play: () => {}, start: () => {}, stop: () => {}, supported: false },
      saveUserGameState: async () => ({ success: true }),
      getUserGameState: async () => ({ state: null }),
      addPlayerScoreToLeaderboard: async () => ({ success: true }),
      getTopNEntriesFromLeaderboard: async () => ({ entries: [] }),
      llm: async ({ messages, systemPrompt, config }) => {
        const res = await fetch('/api/ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages, systemPrompt, config }),
        });
        if (!res.ok) throw new Error(`AI_HTTP_${res.status}`);
        const data = await res.json();
        if (!data?.text) return { text: '__OFFLINE_FALLBACK__' };
        return { text: data.text };
      },
    };
    window.run('play');
  }, 250);
}

if (document.readyState === 'complete') {
  scheduleStandaloneBoot();
} else {
  window.addEventListener('load', scheduleStandaloneBoot);
}
