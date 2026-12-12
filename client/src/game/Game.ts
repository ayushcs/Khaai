import * as THREE from 'three';
import {
  ARENA_CONFIG,
  ARENA_VEHICLE_IDS,
  DEFAULT_VEHICLE_ID,
  POWERUP_DEFS,
  RACE_VEHICLE_CONFIGS,
  RACE_VEHICLE_IDS,
  VEHICLE_CONFIGS,
  getSpawnPoints,
  type InputState,
  type MatchPhase,
  type PowerUpType,
  type RaceVehicleClassId,
  type VehicleClassId,
} from '@khaai/shared';
import { AssetLoader } from '../assets/AssetLoader.js';
import { AudioManager } from '../audio/AudioManager.js';
import { ArenaScene } from './ArenaScene.js';
import { BotAI } from './BotAI.js';
import { ChaseCamera } from './ChaseCamera.js';
import { InputManager } from './InputManager.js';
import { MobileControls } from './MobileControls.js';
import { MultiplayerClient } from '../network/MultiplayerClient.js';
import { PhysicsWorld } from './PhysicsWorld.js';
import { PowerUpManager } from './PowerUpManager.js';
import { RACE_POWERUP_DEFS, RaceCourse } from './RaceCourse.js';
import { StuntCourse } from './StuntCourse.js';
import { VehicleController } from './VehicleController.js';
import { VehicleVisual } from './VehicleVisual.js';

type ArenaEventType = 'earthquake' | 'slippery_floor' | 'low_gravity' | 'wind_gusts';

interface VehicleActor {
  id: string;
  name: string;
  isPlayer: boolean;
  classId: VehicleClassId;
  controller: VehicleController;
  visual: VehicleVisual;
  ai?: BotAI;
  alive: boolean;
}

interface RemoteActorView {
  id: string;
  name: string;
  classId: VehicleClassId;
  visual: VehicleVisual;
  targetPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  initialized: boolean;
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly arenaScene: ArenaScene;
  private readonly chaseCamera: ChaseCamera;
  private readonly input: InputManager;
  private readonly mobileControls: MobileControls;
  private readonly audio: AudioManager;
  private readonly physics: PhysicsWorld;
  private readonly powerUps: PowerUpManager;
  private readonly stuntCourse: StuntCourse;
  private readonly mp = new MultiplayerClient();
  private readonly assetLoader = new AssetLoader();

  private readonly actors: VehicleActor[] = [];
  private readonly remoteViews = new Map<string, RemoteActorView>();
  private readonly colliderToActor = new Map<number, VehicleActor>();
  private readonly collisionCooldowns = new Map<string, number>();

  // UI elements
  private readonly menuOverlay = document.getElementById('menu-overlay')!;
  private readonly hudOverlay = document.getElementById('hud-overlay')!;
  private readonly roomCodePill = document.getElementById('room-code-pill')!;
  private readonly lockRoomBtn = document.getElementById('lock-room-btn')!;
  private readonly fillBotsBtn = document.getElementById('fill-bots-btn')!;
  private readonly exitRoomBtn = document.getElementById('exit-room-btn')!;
  private readonly lobbyPlayersListEl = document.getElementById('lobby-players-list')!;
  private readonly mpOverlay = document.getElementById('mp-overlay')!;
  private readonly mpNameInput = document.getElementById('mp-name-input') as HTMLInputElement;
  private readonly mpCodeInput = document.getElementById('mp-code-input') as HTMLInputElement;
  private readonly mpPasswordInput = document.getElementById('mp-password-input') as HTMLInputElement;
  private readonly mpRoomsList = document.getElementById('mp-rooms-list')!;
  private readonly mpErrorEl = document.getElementById('mp-error')!;
  private readonly hudSpeed = document.getElementById('hud-speed')!;
  private readonly hudNitro = document.getElementById('hud-nitro')!;
  private readonly aliveCountEl = document.getElementById('alive-count')!;
  private readonly matchTimerEl = document.getElementById('match-timer')!;
  private readonly phaseStatusEl = document.getElementById('phase-status')!;
  private readonly eventBannerEl = document.getElementById('event-banner')!;
  private readonly powerupToastEl = document.getElementById('powerup-toast')!;
  private readonly warmupActionsEl = document.getElementById('warmup-actions')!;
  private readonly readyBtn = document.getElementById('ready-btn')!;
  private readonly hudInfoBtn = document.getElementById('hud-info-btn')!;
  private readonly infoOverlay = document.getElementById('info-overlay')!;
  private readonly fullscreenBtn = document.getElementById('fullscreen-btn')!;
  private readonly killFeedEl = document.getElementById('kill-feed')!;
  private readonly countdownEl = document.getElementById('countdown-overlay')!;
  private readonly fallBanner = document.getElementById('fall-banner')!;
  private readonly fallBannerActions = document.getElementById('fall-banner-actions')!;
  private readonly spectateActionsEl = document.getElementById('spectate-actions')!;
  private readonly raceStandingsPill = document.getElementById('race-standings-pill')!;
  private readonly raceMinimapCanvas = document.getElementById('race-minimap') as HTMLCanvasElement;
  private readonly garageOverlay = document.getElementById('garage-overlay')!;
  private readonly garageGrid = document.getElementById('garage-grid')!;
  private readonly garageCloseBtn = document.getElementById('garage-close-btn')!;
  private readonly howtoOverlay = document.getElementById('howto-overlay')!;
  private readonly settingsOverlay = document.getElementById('settings-overlay')!;
  private readonly winnerOverlay = document.getElementById('winner-overlay')!;
  private readonly winnerNameEl = document.getElementById('winner-name')!;
  private readonly winnerStatsEl = document.getElementById('winner-stats')!;
  private readonly rematchBtn = document.getElementById('rematch-btn')!;
  private readonly stuntClearOverlay = document.getElementById('stunt-clear-overlay')!;
  private readonly stuntClearTitle = document.getElementById('stunt-clear-title')!;
  private readonly stuntClearTime = document.getElementById('stunt-clear-time')!;
  private readonly nextLevelBtn = document.getElementById('next-level-btn')!;
  private readonly muteBtn = document.getElementById('mute-btn')!;

  private selectedVehicleId: VehicleClassId = DEFAULT_VEHICLE_ID;
  private isMultiplayer = false;
  private isStuntMode = false;
  private isRaceMode = false;
  private raceElapsed = 0;
  private raceFinished = false;
  private raceCourse!: RaceCourse;
  private raceBotWaypoints: Array<{ x: number; z: number }> = [];
  private raceBotWpIndex = new Map<string, number>();
  private raceActorProgress = new Map<string, { lap: number; progress: number; finished: boolean }>();
  private raceFinishOrder: string[] = [];
  private racePlayerLastLap = 1;
  private stuntLevel = 1;
  private stuntElapsed = 0;
  private stuntCleared = false;
  private stuntStuckTimer = 0;
  private stuntFallCount = 0;
  private matchPhase: MatchPhase = 'warmup';
  private inMenu = true;
  private lastLobbyRenderKey = '';
  private countdownTimer = 0;
  private lastCountdownStep = '';
  private beginBannerTimer = 0;
  private spectatorAngle = 0;

  // Match timer, shrinking & arena events
  private matchTimeLeft = 120;
  private arenaScale = 1.0;
  private eventCooldown = 16;
  private pendingEvent: ArenaEventType | null = null;
  private pendingEventWarnTimer = 0;
  private activeEvent: ArenaEventType | null = null;
  private activeEventTimer = 0;
  private windDirX = 1;
  private windDirZ = 0;
  private toastTimer = 0;

  // Player match stats
  private playerKills = 0;
  private playerRank = 1;

  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();

  private constructor(canvas: HTMLCanvasElement, physics: PhysicsWorld) {
    this.physics = physics;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.arenaScene = new ArenaScene();
    this.chaseCamera = new ChaseCamera(window.innerWidth / window.innerHeight);
    this.input = new InputManager();
    this.mobileControls = new MobileControls();
    this.audio = new AudioManager();
    this.powerUps = new PowerUpManager(this.arenaScene.scene);
    this.stuntCourse = new StuntCourse(this.arenaScene.scene, this.physics);
    this.raceCourse = new RaceCourse(this.arenaScene.scene, this.physics);
    this.raceCourse.setVisible(false);
    this.raceBotWaypoints = this.raceCourse.getWaypoints();

    this.spawnAllActors();
    this.renderGarageCards();
    this.bindUiEvents();
  }

  static async create(canvas: HTMLCanvasElement): Promise<Game> {
    const physics = await PhysicsWorld.create();
    const game = new Game(canvas, physics);
    await Promise.all(game.actors.map((a) => a.visual.ready));
    return game;
  }

  private bindUiEvents(): void {
    document.getElementById('menu-mp-btn')!.addEventListener('click', () => {
      this.mpErrorEl.classList.add('hidden');
      this.mpOverlay.classList.remove('hidden');
      void this.refreshRoomsList();
    });
    document.getElementById('mp-close-btn')!.addEventListener('click', () => {
      this.mpOverlay.classList.add('hidden');
    });
    document.getElementById('mp-refresh-btn')!.addEventListener('click', () => {
      void this.refreshRoomsList();
    });
    document.getElementById('mp-create-btn')!.addEventListener('click', () => {
      void this.handleCreateRoom();
    });
    document.getElementById('mp-join-btn')!.addEventListener('click', () => {
      void this.handleJoinByCode();
    });
    this.roomCodePill.addEventListener('click', () => {
      const code = this.mp.room?.state?.roomCode;
      if (code && navigator.clipboard) {
        const inviteUrl = `${window.location.origin}${import.meta.env.BASE_URL}?room=${code}`;
        void navigator.clipboard.writeText(inviteUrl);
        this.roomCodePill.textContent = `✅ INVITE COPIED! (${code})`;
        setTimeout(() => {
          this.roomCodePill.textContent = `📋 INVITE: ${code} (Copy)`;
        }, 1400);
      }
    });
    this.lockRoomBtn.addEventListener('click', () => {
      const isLocked = Boolean(this.mp.room?.state?.locked);
      if (isLocked) {
        this.mp.sendToggleLock('');
      } else {
        const pwd = window.prompt('Set room password (guests with the link need this):', '1234');
        if (pwd && pwd.trim()) {
          this.mp.sendToggleLock(pwd.trim());
        }
      }
    });
    this.fillBotsBtn.addEventListener('click', () => {
      this.mp.sendToggleFillBots();
    });
    this.exitRoomBtn.addEventListener('click', () => {
      if (this.isMultiplayer) {
        void this.leaveMultiplayerToMenu();
      } else {
        this.exitSoloToMenu();
      }
    });

    // If opened via invite URL (?room=XXXXXX), pre-fill code and open Multiplayer modal
    const urlRoom = new URLSearchParams(window.location.search).get('room');
    if (urlRoom) {
      this.mpCodeInput.value = urlRoom.toUpperCase();
      this.mpOverlay.classList.remove('hidden');
      void this.refreshRoomsList();
    }

    document.getElementById('menu-play-btn')!.addEventListener('click', () => {
      this.isMultiplayer = false;
      this.isStuntMode = false;
      this.inMenu = false;
      this.mobileControls.setStuntMode(false);
      this.hudInfoBtn.classList.add('hidden');
      this.exitRoomBtn.classList.remove('hidden');
      this.menuOverlay.classList.add('hidden');
      this.hudOverlay.classList.remove('hidden');
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (o: string) => Promise<void>;
      };
      orientation?.lock?.('landscape').catch(() => {});
    });
    document.getElementById('menu-stunt-btn')!.addEventListener('click', () => {
      this.startStuntRush(1);
    });
    document.getElementById('menu-race-btn')!.addEventListener('click', () => {
      this.startRaceMode();
    });
    document.getElementById('solo-restart-btn')?.addEventListener('click', () => {
      if (this.isMultiplayer) return;
      this.resetMatch();
      this.startCountdown();
    });
    document.getElementById('spectate-restart-btn')?.addEventListener('click', () => {
      if (this.isMultiplayer) return;
      this.resetMatch();
      this.startCountdown();
    });
    document.getElementById('solo-spectate-btn')?.addEventListener('click', () => {
      this.fallBanner.classList.add('hidden');
      this.fallBannerActions.classList.add('hidden');
      this.spectateActionsEl.classList.remove('hidden');
    });
    this.nextLevelBtn.addEventListener('click', () => {
      this.startStuntRush(this.stuntLevel + 1);
    });
    document.getElementById('menu-garage-btn')!.addEventListener('click', () => {
      this.renderGarageCards();
      this.garageOverlay.classList.remove('hidden');
    });
    document.getElementById('menu-howto-btn')!.addEventListener('click', () => {
      this.howtoOverlay.classList.remove('hidden');
    });
    document.getElementById('howto-close-btn')!.addEventListener('click', () => {
      this.howtoOverlay.classList.add('hidden');
    });
    document.getElementById('menu-settings-btn')!.addEventListener('click', () => {
      this.settingsOverlay.classList.remove('hidden');
    });
    document.getElementById('hud-settings-btn')!.addEventListener('click', () => {
      this.settingsOverlay.classList.remove('hidden');
    });
    document.getElementById('settings-close-btn')!.addEventListener('click', () => {
      this.settingsOverlay.classList.add('hidden');
    });
    document.getElementById('settings-change-car-btn')!.addEventListener('click', () => {
      this.settingsOverlay.classList.add('hidden');
      if (this.matchPhase !== 'warmup') {
        this.showToast('🚫 Cannot change car once the race/match has started!');
        return;
      }
      this.renderGarageCards();
      this.garageOverlay.classList.remove('hidden');
    });
    document.getElementById('settings-fullscreen-btn')!.addEventListener('click', () => {
      this.toggleFullscreen();
    });
    this.fullscreenBtn.addEventListener('click', () => {
      this.toggleFullscreen();
    });
    this.hudInfoBtn.addEventListener('click', () => {
      this.infoOverlay.classList.remove('hidden');
    });
    document.getElementById('info-close-btn')!.addEventListener('click', () => {
      this.infoOverlay.classList.add('hidden');
    });

    const sensInput = document.getElementById('setting-sens') as HTMLInputElement;
    sensInput.addEventListener('input', () => {
      this.chaseCamera.setSensitivity(parseFloat(sensInput.value));
    });

    const qualitySelect = document.getElementById('setting-quality') as HTMLSelectElement;
    qualitySelect.addEventListener('change', () => {
      this.applyGraphicsQuality(qualitySelect.value as 'high' | 'medium' | 'low');
    });

    const touchCheck = document.getElementById('setting-touch') as HTMLInputElement;
    touchCheck.addEventListener('change', () => {
      this.mobileControls.setVisible(touchCheck.checked);
    });

    const muteCheck = document.getElementById('setting-mute') as HTMLInputElement;
    muteCheck.addEventListener('change', () => {
      if (muteCheck.checked !== this.audio.isMuted()) {
        this.handleToggleMute();
      }
    });

    this.input.onToggleMute = () => this.handleToggleMute();
    const respawnAtCheckpoint = () => {
      if (this.isStuntMode && !this.stuntCleared) {
        const player = this.actors[0];
        if (player) {
          this.stuntStuckTimer = 0;
          player.controller.reset(this.stuntCourse.respawnPos, this.stuntCourse.respawnYaw);
          this.syncActorVisual(player);
          this.chaseCamera.snapTo(player.visual.root.position, player.visual.root.quaternion);
        }
      }
    };
    this.input.onRespawn = respawnAtCheckpoint;
    this.mobileControls.onRespawn = respawnAtCheckpoint;
    this.muteBtn.addEventListener('click', () => this.handleToggleMute());
    this.garageCloseBtn.addEventListener('click', () => this.closeGarage());
    this.readyBtn.addEventListener('click', () => this.startCountdown());
    this.rematchBtn.addEventListener('click', () => this.resetMatch());
    window.addEventListener('keydown', this.handleGlobalKey);
    window.addEventListener('resize', this.handleResize);
  }

  private applyGraphicsQuality(q: 'high' | 'medium' | 'low'): void {
    if (q === 'high') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
    } else if (q === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
      this.renderer.shadowMap.enabled = true;
    } else {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
    }
  }

  private spawnAllActors(): void {
    const spawns = getSpawnPoints(21, 8);
    const botClasses: VehicleClassId[] = [
      'monster_truck',
      'sports_car',
      'indian_truck',
      'hatchback',
      'sports_car',
      'monster_truck',
      'indian_truck',
    ];

    for (let i = 0; i < 8; i++) {
      const isPlayer = i === 0;
      const classId: VehicleClassId = isPlayer ? this.selectedVehicleId : botClasses[i - 1];
      const config = VEHICLE_CONFIGS[classId];
      const spawn = spawns[i];
      const name = isPlayer ? 'YOU' : `BOT-${i}`;

      const controller = new VehicleController(this.physics, config, spawn.position, spawn.yaw);
      const visual = new VehicleVisual(config, this.assetLoader, name, isPlayer);
      this.arenaScene.scene.add(visual.root);

      const actor: VehicleActor = {
        id: isPlayer ? 'player' : `bot-${i}`,
        name,
        isPlayer,
        classId,
        controller,
        visual,
        ai: isPlayer ? undefined : new BotAI(),
        alive: true,
      };

      this.actors.push(actor);
      this.colliderToActor.set(controller.collider.handle, actor);
      this.syncActorVisual(actor);
    }

    const player = this.actors[0];
    this.chaseCamera.snapTo(player.visual.root.position, player.visual.root.quaternion);
    this.updateAliveHud();
  }

  private toggleFullscreen(): void {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    const isFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    if (!isFs) {
      const req = root.requestFullscreen
        ? root.requestFullscreen({ navigationUI: 'hide' })
        : root.webkitRequestFullscreen?.();
      if (req && typeof (req as Promise<void>).then === 'function') {
        (req as Promise<void>).catch(() => {
          this.showToast('Fullscreen blocked — use browser menu or Add to Home Screen');
        });
      } else if (!root.requestFullscreen && !root.webkitRequestFullscreen) {
        this.showToast('Use Share → Add to Home Screen for fullscreen on iOS');
      }
    } else {
      const exit = doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.();
      if (exit && typeof (exit as Promise<void>).catch === 'function') {
        (exit as Promise<void>).catch(() => {});
      }
    }
  }

  private showToast(text: string): void {
    this.powerupToastEl.textContent = text;
    this.powerupToastEl.classList.remove('hidden');
    this.toastTimer = 3.0;
  }

  private openGarage(): void {
    if (this.matchPhase !== 'warmup') return;
    this.renderGarageCards();
    this.garageOverlay.classList.remove('hidden');
  }

  private closeGarage(): void {
    this.garageOverlay.classList.add('hidden');
  }

  private renderGarageCards(): void {
    this.garageGrid.innerHTML = '';
    const configs = this.isRaceMode
      ? RACE_VEHICLE_IDS.map((id) => RACE_VEHICLE_CONFIGS[id])
      : ARENA_VEHICLE_IDS.map((id) => VEHICLE_CONFIGS[id]);
    for (const cfg of configs) {
      const isSelected = cfg.id === this.selectedVehicleId;
      const card = document.createElement('div');
      card.className = `car-card${isSelected ? ' selected' : ''}`;

      const speedPct = Math.round((cfg.maxSpeed / 36) * 100);
      const accelPct = Math.round((cfg.acceleration / 52) * 100);
      const knockPct = Math.round((cfg.pushPower / 2.0) * 100);
      const defPct = Math.round((cfg.knockbackResistance / 2.0) * 100);

      card.innerHTML = `
        <div class="car-card-title">${cfg.name}</div>
        <div class="car-card-tag">${cfg.tagline}</div>
        <div class="stat-row">
          <div class="stat-label"><span>Top Speed</span><span>${Math.round(cfg.maxSpeed * 3.6)} KM/H</span></div>
          <div class="stat-track"><div class="stat-fill" style="width:${speedPct}%"></div></div>
        </div>
        <div class="stat-row">
          <div class="stat-label"><span>Acceleration</span><span>${accelPct}%</span></div>
          <div class="stat-track"><div class="stat-fill" style="width:${accelPct}%"></div></div>
        </div>
        <div class="stat-row">
          <div class="stat-label"><span>Push Power</span><span>${knockPct}%</span></div>
          <div class="stat-track"><div class="stat-fill" style="width:${knockPct}%"></div></div>
        </div>
        <div class="stat-row">
          <div class="stat-label"><span>Defense</span><span>${defPct}%</span></div>
          <div class="stat-track"><div class="stat-fill" style="width:${defPct}%"></div></div>
        </div>
        <div class="pros-cons">
          ${cfg.pros.map((p) => `<div class="pro-item">+ ${p}</div>`).join('')}
          ${cfg.cons.map((c) => `<div class="con-item">- ${c}</div>`).join('')}
        </div>
        <button class="select-car-btn" type="button">${isSelected ? 'SELECTED' : 'SELECT RIDE'}</button>
      `;

      card.querySelector('.select-car-btn')!.addEventListener('click', () => {
        void this.swapPlayerVehicle(cfg.id);
        this.closeGarage();
      });
      this.garageGrid.appendChild(card);
    }
  }

  private async swapPlayerVehicle(classId: VehicleClassId): Promise<void> {
    this.selectedVehicleId = classId;
    if (this.isMultiplayer) {
      this.mp.sendSelectCar(classId);
      this.renderGarageCards();
      return;
    }
    const player = this.actors[0];
    if (!player || player.classId === classId) {
      this.renderGarageCards();
      return;
    }

    const pos = player.controller.body.translation();
    const spawnPos = { x: pos.x, y: Math.max(1.5, pos.y), z: pos.z };

    this.colliderToActor.delete(player.controller.collider.handle);
    this.physics.removeVehicleBody(player.controller.body);
    this.arenaScene.scene.remove(player.visual.root);

    const config = VEHICLE_CONFIGS[classId];
    const newController = new VehicleController(this.physics, config, spawnPos, 0);
    const newVisual = new VehicleVisual(config, this.assetLoader, player.name, true);
    this.arenaScene.scene.add(newVisual.root);

    player.classId = classId;
    player.controller = newController;
    player.visual = newVisual;
    this.colliderToActor.set(newController.collider.handle, player);
    await newVisual.ready;
    this.syncActorVisual(player);
    this.renderGarageCards();
  }

  start(): void {
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private handleGlobalKey = (e: KeyboardEvent): void => {
    if (e.code === 'Enter' && !this.inMenu && this.matchPhase === 'warmup') {
      this.closeGarage();
      this.startCountdown();
    }
  };

  private handleToggleMute(): void {
    const muted = this.audio.toggleMute();
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
    const muteCheck = document.getElementById('setting-mute') as HTMLInputElement | null;
    if (muteCheck) muteCheck.checked = muted;
  }

  private respawnAllToRing(): void {
    const spawns = getSpawnPoints(21, 8);
    this.actors.forEach((actor, i) => {
      const spawn = spawns[i];
      actor.alive = true;
      actor.visual.root.visible = true;
      actor.controller.reset(spawn.position, spawn.yaw);
      this.syncActorVisual(actor);
    });
    this.collisionCooldowns.clear();
    const player = this.actors[0];
    this.chaseCamera.snapTo(player.visual.root.position, player.visual.root.quaternion);
    this.updateAliveHud();
  }

  private startCountdown(): void {
    if (this.isMultiplayer) {
      this.mp.sendReady();
      return;
    }
    if (this.matchPhase !== 'warmup') return;
    this.closeGarage();

    if (this.isRaceMode) {
      this.placeRacersOnGrid();
      this.raceCourse.reset();
      this.raceElapsed = 0;
      this.raceFinished = false;
      this.racePlayerLastLap = 1;
      this.raceActorProgress.clear();
      this.raceBotWpIndex.clear();
      this.raceFinishOrder = [];
      this.matchTimerEl.textContent = '00:00';
      this.aliveCountEl.textContent = `LAP 1 / ${RaceCourse.TOTAL_LAPS}  |  POS: 1 / 6`;
    } else {
      this.respawnAllToRing();
      this.playerKills = 0;
      this.playerRank = 1;
      this.matchTimeLeft = 120;
      this.arenaScale = 1.0;
      this.physics.setArenaScale(1.0);
      this.arenaScene.setArenaScale(1.0);
      this.clearArenaEvent();
      this.powerUps.reset();
      this.updateTimerHud();
    }

    this.matchPhase = 'countdown';
    this.countdownTimer = 3.2;
    this.lastCountdownStep = '';
    this.warmupActionsEl.classList.add('hidden');
    this.phaseStatusEl.textContent = this.isRaceMode ? 'ENGINES READY!' : 'GET READY!';
    this.audio.playCountdown();
  }

  private resetMatch(): void {
    if (this.isMultiplayer) {
      this.mp.sendRematch();
      return;
    }
    if (this.isRaceMode) {
      this.placeRacersOnGrid();
      this.raceCourse.reset();
      this.raceElapsed = 0;
      this.raceFinished = false;
      this.racePlayerLastLap = 1;
      this.raceActorProgress.clear();
      this.raceBotWpIndex.clear();
      this.raceFinishOrder = [];
      this.matchTimerEl.textContent = '00:00';
      this.aliveCountEl.textContent = `LAP 1 / ${RaceCourse.TOTAL_LAPS}  |  POS: 1 / 6`;
      this.phaseStatusEl.textContent = 'PICK A RACE CAR & HIT READY!';
    } else {
      this.respawnAllToRing();
      this.matchTimeLeft = 120;
      this.arenaScale = 1.0;
      this.physics.setArenaScale(1.0);
      this.arenaScene.setArenaScale(1.0);
      this.clearArenaEvent();
      this.powerUps.reset();
      this.updateTimerHud();
    }

    this.killFeedEl.innerHTML = '';
    this.winnerOverlay.classList.add('hidden');
    this.fallBanner.classList.add('hidden');
    this.fallBannerActions.classList.add('hidden');
    this.spectateActionsEl.classList.add('hidden');
    this.countdownEl.classList.add('hidden');
    this.warmupActionsEl.classList.remove('hidden');

    this.matchPhase = 'warmup';
    this.beginBannerTimer = 0;
    this.physics.setWarmupWallsEnabled(true);
    this.arenaScene.setWarmupBarriersVisible(true);
    this.phaseStatusEl.textContent = 'WARM-UP — DRIVE & BUMP!';
  }

  private syncActorVisual(actor: VehicleActor): void {
    const p = actor.controller.body.translation();
    const r = actor.controller.body.rotation();
    actor.visual.root.position.set(p.x, p.y, p.z);
    actor.visual.root.quaternion.set(r.x, r.y, r.z, r.w);
  }

  private handleVehicleCollision = (handleA: number, handleB: number): void => {
    const actorA = this.colliderToActor.get(handleA);
    const actorB = this.colliderToActor.get(handleB);
    if (!actorA || !actorB || actorA === actorB || !actorA.alive || !actorB.alive) return;

    const pairKey = handleA < handleB ? `${handleA}:${handleB}` : `${handleB}:${handleA}`;
    const now = performance.now();
    const lastHit = this.collisionCooldowns.get(pairKey) ?? 0;
    if (now - lastHit < 220) return;
    this.collisionCooldowns.set(pairKey, now);

    const posA = actorA.controller.body.translation();
    const posB = actorB.controller.body.translation();
    const velA = actorA.controller.body.linvel();
    const velB = actorB.controller.body.linvel();

    const dx = posB.x - posA.x;
    const dz = posB.z - posA.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist;
    const nz = dz / dist;

    const relVx = velA.x - velB.x;
    const relVz = velA.z - velB.z;
    const closingSpeed = Math.max(3, Math.abs(relVx * nx + relVz * nz));

    const cfgA = actorA.controller;
    const cfgB = actorB.controller;

    const baseDeltaV = Math.min(18, 8.5 + closingSpeed * 0.45);
    const ratioAtoB = THREE.MathUtils.clamp(
      Math.sqrt(cfgA.getEffectiveMass() / cfgB.getEffectiveMass()) *
        (cfgA.getEffectivePushPower() / cfgB.getEffectiveKnockbackResistance()),
      0.65,
      1.55
    );
    const ratioBtoA = THREE.MathUtils.clamp(
      Math.sqrt(cfgB.getEffectiveMass() / cfgA.getEffectiveMass()) *
        (cfgB.getEffectivePushPower() / cfgA.getEffectiveKnockbackResistance()),
      0.65,
      1.55
    );

    const dvOnB = THREE.MathUtils.clamp(baseDeltaV * ratioAtoB, 10, 26);
    const dvOnA = THREE.MathUtils.clamp(baseDeltaV * ratioBtoA, 10, 26);

    const impulseOnB = dvOnB * cfgB.config.mass;
    const impulseOnA = dvOnA * cfgA.config.mass;

    cfgB.applyKnockback(nx * impulseOnB, 2.2 * cfgB.config.mass, nz * impulseOnB, 0.34, actorA.id);
    cfgA.applyKnockback(-nx * impulseOnA, 2.2 * cfgA.config.mass, -nz * impulseOnA, 0.34, actorB.id);

    this.arenaScene.spawnImpactSparks(
      (posA.x + posB.x) * 0.5,
      (posA.y + posB.y) * 0.5 + 0.4,
      (posA.z + posB.z) * 0.5,
      8
    );

    if (actorA.isPlayer || actorB.isPlayer) {
      const intensity = Math.min(1, closingSpeed / 25);
      this.chaseCamera.addShake(0.28 + intensity * 0.55);
      this.audio.playCollision(intensity);
    }
  };

  private applyPowerUp(actor: VehicleActor, type: PowerUpType): void {
    const def = POWERUP_DEFS[type];
    const ctrl = actor.controller;

    if (type === 'nitro_refill') {
      ctrl.nitroFuel = ctrl.config.nitroMaxFuel;
    } else if (type === 'shield') {
      ctrl.effects.shield = def.durationSec;
    } else if (type === 'giant_bumper') {
      ctrl.effects.giant_bumper = def.durationSec;
    } else if (type === 'heavyweight') {
      ctrl.effects.heavyweight = def.durationSec;
    } else if (type === 'slippery_tyres') {
      ctrl.effects.slippery_tyres = def.durationSec;
    } else if (type === 'shockwave') {
      const p = ctrl.body.translation();
      this.powerUps.spawnShockwave(p.x, p.z);
      for (const other of this.actors) {
        if (other === actor || !other.alive) continue;
        const op = other.controller.body.translation();
        const dx = op.x - p.x;
        const dz = op.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.1 && dist < 14) {
          const strength = (1 - dist / 14) * 22 + 8;
          other.controller.applyKnockback(
            (dx / dist) * strength * other.controller.config.mass,
            3.0 * other.controller.config.mass,
            (dz / dist) * strength * other.controller.config.mass,
            0.35,
            actor.id
          );
        }
      }
      if (actor.isPlayer) this.chaseCamera.addShake(0.6);
    }

    if (actor.isPlayer) {
      this.powerupToastEl.textContent = `${def.icon} ${def.label}`;
      this.powerupToastEl.classList.remove('hidden');
      this.toastTimer = 2.4;
    }
  }

  private clearArenaEvent(): void {
    this.pendingEvent = null;
    this.activeEvent = null;
    this.eventCooldown = 18;
    this.physics.setGravity(ARENA_CONFIG.gravity);
    this.arenaScene.setFloorTint(0xffffff);
    this.eventBannerEl.classList.add('hidden');
    for (const a of this.actors) {
      a.controller.envSlipperyFloor = false;
    }
  }

  private updateArenaEventsAndShrink(dt: number): void {
    if (this.matchPhase !== 'playing') return;

    // Match timer & shrinking platform
    this.matchTimeLeft = Math.max(0, this.matchTimeLeft - dt);
    this.updateTimerHud();

    // Gradually shrink from 1.0 to 0.55 during the second half of the match
    if (this.matchTimeLeft < 75) {
      const shrinkProgress = Math.min(1, (75 - this.matchTimeLeft) / 75);
      const targetScale = 1.0 - shrinkProgress * 0.45;
      if (Math.abs(targetScale - this.arenaScale) > 0.01) {
        this.arenaScale = targetScale;
        this.physics.setArenaScale(targetScale);
        this.arenaScene.setArenaScale(targetScale);
      }
    }

    // Random arena event cycle
    if (this.activeEvent) {
      this.activeEventTimer -= dt;
      if (this.activeEvent === 'earthquake') {
        this.chaseCamera.addShake(0.18);
      } else if (this.activeEvent === 'wind_gusts') {
        for (const a of this.actors) {
          if (!a.alive) continue;
          a.controller.body.applyImpulse(
            {
              x: this.windDirX * 14 * dt * a.controller.config.mass,
              y: 0,
              z: this.windDirZ * 14 * dt * a.controller.config.mass,
            },
            true
          );
        }
      }
      if (this.activeEventTimer <= 0) {
        this.clearArenaEvent();
      }
    } else if (this.pendingEvent) {
      this.pendingEventWarnTimer -= dt;
      const secs = Math.max(1, Math.ceil(this.pendingEventWarnTimer));
      const label = this.pendingEvent.replace('_', ' ').toUpperCase();
      this.eventBannerEl.textContent = `⚠️ ${label} IN ${secs}...`;
      this.eventBannerEl.classList.remove('hidden');

      if (this.pendingEventWarnTimer <= 0) {
        this.activeEvent = this.pendingEvent;
        this.pendingEvent = null;
        this.activeEventTimer = 8.0;
        this.eventBannerEl.textContent = `🔥 ${label} ACTIVE!`;

        if (this.activeEvent === 'slippery_floor') {
          this.arenaScene.setFloorTint(0x9be2ff);
          for (const a of this.actors) a.controller.envSlipperyFloor = true;
        } else if (this.activeEvent === 'low_gravity') {
          this.physics.setGravity(ARENA_CONFIG.gravity * 0.48);
        } else if (this.activeEvent === 'wind_gusts') {
          const ang = Math.random() * Math.PI * 2;
          this.windDirX = Math.cos(ang);
          this.windDirZ = Math.sin(ang);
        }
      }
    } else {
      this.eventCooldown -= dt;
      if (this.eventCooldown <= 0) {
        const pool: ArenaEventType[] = ['earthquake', 'slippery_floor', 'low_gravity', 'wind_gusts'];
        this.pendingEvent = pool[Math.floor(Math.random() * pool.length)];
        this.pendingEventWarnTimer = 3.0;
      }
    }
  }

  private updateTimerHud(): void {
    const total = Math.ceil(this.matchTimeLeft);
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    this.matchTimerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  private updateCountdown(dt: number): void {
    if (this.matchPhase === 'countdown') {
      this.countdownTimer -= dt;
      let stepLabel = '3';
      if (this.countdownTimer <= 0.15) {
        stepLabel = 'BEGIN!';
        this.matchPhase = 'playing';
        this.beginBannerTimer = 0.9;
        if (!this.isRaceMode) {
          this.physics.setWarmupWallsEnabled(false);
          this.arenaScene.setWarmupBarriersVisible(false);
        }
        this.phaseStatusEl.textContent = this.isRaceMode
          ? 'RACE! STAY ON ASPHALT!'
          : 'BATTLE! PUSH THEM OFF!';
      } else if (this.countdownTimer <= 1.15) {
        stepLabel = '1';
      } else if (this.countdownTimer <= 2.15) {
        stepLabel = '2';
      }

      if (stepLabel !== this.lastCountdownStep) {
        this.lastCountdownStep = stepLabel;
        this.countdownEl.textContent = stepLabel;
        this.countdownEl.classList.remove('hidden', 'begin');
        if (stepLabel === 'BEGIN!') {
          this.countdownEl.classList.add('begin');
        }
        void this.countdownEl.offsetWidth;
      }
    } else if (this.beginBannerTimer > 0) {
      this.beginBannerTimer -= dt;
      if (this.beginBannerTimer <= 0) {
        this.countdownEl.classList.add('hidden');
      }
    }
  }

  private eliminateActor(actor: VehicleActor): void {
    if (!actor.alive) return;
    const aliveBefore = this.actors.filter((a) => a.alive).length;
    actor.alive = false;
    actor.visual.root.visible = false;

    const killerId =
      actor.controller.lastHitById && performance.now() - actor.controller.lastHitTime < 5000
        ? actor.controller.lastHitById
        : null;
    const killer = killerId ? this.actors.find((a) => a.id === killerId) : null;

    const msg = killer
      ? `${killer.name} pushed ${actor.name} into the KHAAI!`
      : `${actor.name} fell into the KHAAI!`;
    this.addKillFeed(msg);

    if (actor.isPlayer) {
      this.playerRank = aliveBefore;
      this.audio.playFall();
      this.audio.playSlammed();
      this.audio.stopVehicleLoops();
      this.fallBanner.classList.remove('hidden');
      this.fallBannerActions.classList.toggle('hidden', this.isMultiplayer);
    } else if (killer?.isPlayer) {
      this.playerKills += 1;
      this.audio.playGonnaCry();
    }

    this.updateAliveHud();

    const aliveActors = this.actors.filter((a) => a.alive);
    if (aliveActors.length <= 1 && this.matchPhase === 'playing') {
      this.matchPhase = 'ended';
      this.clearArenaEvent();
      this.audio.stopVehicleLoops();
      const winner = aliveActors[0];
      if (winner?.isPlayer) this.playerRank = 1;
      this.winnerNameEl.textContent = winner ? `${winner.name} WINS!` : 'DRAW!';
      this.winnerStatsEl.textContent = `Rank: #${this.playerRank}   |   KOs: ${this.playerKills}`;
      this.winnerOverlay.classList.remove('hidden');
      this.fallBanner.classList.add('hidden');
    this.fallBannerActions.classList.add('hidden');
    this.spectateActionsEl.classList.add('hidden');
    }
  }

  private addKillFeed(text: string): void {
    const item = document.createElement('div');
    item.className = 'kill-item';
    item.textContent = text;
    this.killFeedEl.prepend(item);
    while (this.killFeedEl.children.length > 5) {
      this.killFeedEl.lastElementChild?.remove();
    }
    window.setTimeout(() => {
      item.classList.add('fade-out');
      window.setTimeout(() => item.remove(), 320);
    }, 4200);
  }

  private updateAliveHud(): void {
    const alive = this.actors.filter((a) => a.alive).length;
    this.aliveCountEl.textContent = `ALIVE: ${alive} / ${this.actors.length}`;
  }

  private showMpError(msg: string): void {
    this.mpErrorEl.textContent = msg;
    this.mpErrorEl.classList.remove('hidden');
  }

  private async refreshRoomsList(): Promise<void> {
    this.mpRoomsList.innerHTML = '<div class="mp-room-item">Loading rooms...</div>';
    try {
      const rooms = await this.mp.listRooms();
      this.mpRoomsList.innerHTML = '';
      if (rooms.length === 0) {
        this.mpRoomsList.innerHTML =
          '<div class="mp-room-item">No open rooms yet — create one!</div>';
        return;
      }
      for (const r of rooms) {
        const row = document.createElement('div');
        row.className = 'mp-room-item';
        row.innerHTML = `
          <span>${r.locked ? '🔒 ' : ''}ROOM <strong>${r.roomCode}</strong> (${r.players}/${r.maxClients}) · ${r.phase.toUpperCase()}</span>
          <button class="mp-room-join" type="button">${r.players >= r.maxClients ? 'SPECTATE' : 'JOIN'}</button>
        `;
        row.querySelector('.mp-room-join')!.addEventListener('click', () => {
          void this.joinExistingRoom(r.roomId);
        });
        this.mpRoomsList.appendChild(row);
      }
    } catch {
      this.mpRoomsList.innerHTML =
        '<div class="mp-room-item">Server offline (start server on port 2567)</div>';
    }
  }

  private getPlayerNickname(): string {
    const typed = this.mpNameInput.value.trim();
    if (typed) return typed;
    const pool = [
      'TurboTiger',
      'DriftKing',
      'NitroFox',
      'RoadBlazer',
      'ApexWolf',
      'DesiRacer',
      'SpeedViper',
      'CrashBandit',
      'VortexKid',
      'NeonRacer',
    ];
    const randomName = `${pool[Math.floor(Math.random() * pool.length)]}${Math.floor(10 + Math.random() * 89)}`;
    this.mpNameInput.value = randomName;
    return randomName;
  }

  private async handleCreateRoom(): Promise<void> {
    this.mpErrorEl.classList.add('hidden');
    const name = this.getPlayerNickname();
    try {
      await this.mp.createRoom(name, this.selectedVehicleId);
      this.enterMultiplayerRoom();
    } catch (err) {
      this.showMpError(err instanceof Error ? err.message : 'Failed to create room');
    }
  }

  private async handleJoinByCode(): Promise<void> {
    this.mpErrorEl.classList.add('hidden');
    const name = this.getPlayerNickname();
    const code = this.mpCodeInput.value.trim();
    const pwd = this.mpPasswordInput.value.trim();
    if (!code) {
      this.showMpError('Enter a room code to join');
      return;
    }
    try {
      await this.mp.joinByCode(code, name, this.selectedVehicleId, pwd);
      this.enterMultiplayerRoom();
    } catch (err) {
      this.showMpError(err instanceof Error ? err.message : 'Failed to join room');
    }
  }

  private async joinExistingRoom(roomId: string): Promise<void> {
    this.mpErrorEl.classList.add('hidden');
    const name = this.getPlayerNickname();
    const pwd = this.mpPasswordInput.value.trim();
    try {
      await this.mp.joinById(roomId, name, this.selectedVehicleId, pwd);
      this.enterMultiplayerRoom();
    } catch (err) {
      this.showMpError(err instanceof Error ? err.message : 'Failed to join room');
    }
  }

  private enterMultiplayerRoom(): void {
    const room = this.mp.room;
    if (!room) return;

    this.isMultiplayer = true;
    this.inMenu = false;
    this.mpOverlay.classList.add('hidden');
    this.menuOverlay.classList.add('hidden');
    this.hudOverlay.classList.remove('hidden');

    // Clear local solo bot actors from scene
    for (const actor of this.actors) {
      this.arenaScene.scene.remove(actor.visual.root);
      this.physics.removeVehicleBody(actor.controller.body);
    }
    this.actors.length = 0;
    this.colliderToActor.clear();
    this.powerUps.reset();
    this.killFeedEl.innerHTML = '';

    this.hudInfoBtn.classList.remove('hidden');
    this.exitRoomBtn.classList.remove('hidden');

    room.onMessage('kicked', () => {
      void this.leaveMultiplayerToMenu('You were kicked by the host.');
    });

    room.onMessage('roomClosed', (data: { reason?: string }) => {
      void this.leaveMultiplayerToMenu(data?.reason || 'Room got closed by the host.');
    });

    room.onLeave((code) => {
      if (this.isMultiplayer && code !== 4000) {
        void this.leaveMultiplayerToMenu('Disconnected from room.');
      }
    });

    room.onMessage('countdownStart', () => {
      this.audio.playCountdown();
    });

    room.onMessage(
      'collision',
      (data: { x: number; y: number; z: number; intensity: number; players: string[] }) => {
        this.arenaScene.spawnImpactSparks(data.x, data.y, data.z, 8);
        if (data.players?.includes(room.sessionId)) {
          this.chaseCamera.addShake(0.28 + data.intensity * 0.55);
          this.audio.playCollision(data.intensity);
        }
      }
    );

    room.onMessage('shockwave', (data: { x: number; z: number }) => {
      this.powerUps.spawnShockwave(data.x, data.z);
    });

    room.onMessage('powerupPicked', (data: { playerId: string; type: PowerUpType }) => {
      if (data.playerId === room.sessionId) {
        const def = POWERUP_DEFS[data.type];
        if (def) {
          this.powerupToastEl.textContent = `${def.icon} ${def.label}`;
          this.powerupToastEl.classList.remove('hidden');
          this.toastTimer = 2.4;
        }
      }
    });

    room.onMessage(
      'eliminated',
      (data: {
        victimId: string;
        victimName: string;
        killerId: string | null;
        killerName: string | null;
      }) => {
        const msg = data.killerName
          ? `${data.killerName} pushed ${data.victimName} into the KHAAI!`
          : `${data.victimName} fell into the KHAAI!`;
        this.addKillFeed(msg);
        if (data.victimId === room.sessionId) {
          this.audio.playFall();
          this.audio.playSlammed();
          this.audio.stopVehicleLoops();
        } else if (data.killerId === room.sessionId) {
          this.audio.playGonnaCry();
        }
      }
    );
  }

  private async leaveMultiplayerToMenu(notice?: string): Promise<void> {
    this.isMultiplayer = false;
    this.inMenu = true;
    this.lastLobbyRenderKey = '';
    this.audio.stopVehicleLoops();

    for (const view of this.remoteViews.values()) {
      this.arenaScene.scene.remove(view.visual.root);
    }
    this.remoteViews.clear();
    this.powerUps.reset();

    // Restore local solo actors synchronously before awaiting mp.leave()
    if (this.actors.length === 0) {
      this.spawnAllActors();
    }

    this.hudInfoBtn.classList.add('hidden');
    this.infoOverlay.classList.add('hidden');
    this.lockRoomBtn.classList.add('hidden');
    this.fillBotsBtn.classList.add('hidden');
    this.exitRoomBtn.classList.add('hidden');
    this.hudOverlay.classList.add('hidden');
    this.winnerOverlay.classList.add('hidden');
    this.fallBanner.classList.add('hidden');
    this.fallBannerActions.classList.add('hidden');
    this.spectateActionsEl.classList.add('hidden');
    this.countdownEl.classList.add('hidden');
    this.menuOverlay.classList.remove('hidden');

    await this.mp.leave();

    if (notice) {
      this.mpOverlay.classList.remove('hidden');
      this.showMpError(notice);
      void this.refreshRoomsList();
    }
  }

  private startStuntRush(level: number): void {
    this.isMultiplayer = false;
    this.isStuntMode = true;
    this.stuntLevel = level;
    this.stuntElapsed = 0;
    this.stuntCleared = false;
    this.stuntStuckTimer = 0;
    this.stuntFallCount = 0;
    this.inMenu = false;

    this.menuOverlay.classList.add('hidden');
    this.stuntClearOverlay.classList.add('hidden');
    this.winnerOverlay.classList.add('hidden');
    this.fallBanner.classList.add('hidden');
    this.fallBannerActions.classList.add('hidden');
    this.spectateActionsEl.classList.add('hidden');
    this.hudOverlay.classList.remove('hidden');
    this.hudInfoBtn.classList.add('hidden');
    this.exitRoomBtn.classList.remove('hidden');
    this.warmupActionsEl.classList.add('hidden');
    this.mobileControls.setStuntMode(true);

    // Hide battle arena & bots
    this.arenaScene.setPlatformVisible(false);
    this.arenaScene.setWarmupBarriersVisible(false);
    this.physics.setArenaEnabled(false);
    this.physics.setWarmupWallsEnabled(false);
    this.powerUps.reset();
    this.killFeedEl.innerHTML = '';

    for (let i = 1; i < this.actors.length; i++) {
      this.actors[i].alive = false;
      this.actors[i].visual.root.visible = false;
    }

    this.stuntCourse.buildLevel(level);
    const player = this.actors[0];
    if (player) {
      player.alive = true;
      player.visual.root.visible = true;
      player.controller.reset(this.stuntCourse.startPos, 0);
      this.syncActorVisual(player);
      this.chaseCamera.snapTo(player.visual.root.position, player.visual.root.quaternion);
    }

    this.matchPhase = 'playing';
    this.aliveCountEl.textContent = `LEVEL ${level}`;
    this.phaseStatusEl.textContent = 'STUNT RUSH — REACH FINISH! (F: JUMP)';
    this.matchTimerEl.textContent = '00:00';
  }

  private async rebuildActorClass(actor: VehicleActor, classId: VehicleClassId): Promise<void> {
    if (actor.classId === classId) return;
    const pos = actor.controller.body.translation();
    const spawnPos = { x: pos.x, y: Math.max(1.5, pos.y + 0.3), z: pos.z };
    this.colliderToActor.delete(actor.controller.collider.handle);
    this.physics.world.removeRigidBody(actor.controller.body);
    this.arenaScene.scene.remove(actor.visual.root);

    const config = VEHICLE_CONFIGS[classId];
    const newController = new VehicleController(this.physics, config, spawnPos, 0);
    const newVisual = new VehicleVisual(config, this.assetLoader, actor.name, actor.isPlayer);
    this.arenaScene.scene.add(newVisual.root);

    actor.classId = classId;
    actor.controller = newController;
    actor.visual = newVisual;
    this.colliderToActor.set(newController.collider.handle, actor);
    await newVisual.ready;
    this.syncActorVisual(actor);
  }

  private placeRacersOnGrid(): void {
    const grid = this.raceCourse.getStartGrid(6);
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i];
      if (i < 6) {
        const slot = grid[i];
        actor.alive = true;
        actor.visual.root.visible = true;
        actor.controller.reset({ x: slot.x, y: slot.y, z: slot.z }, slot.yaw);
        this.syncActorVisual(actor);
      } else {
        actor.alive = false;
        actor.visual.root.visible = false;
      }
    }
    const player = this.actors[0];
    if (player) {
      this.chaseCamera.snapTo(player.visual.root.position, player.visual.root.quaternion);
    }
  }

  private startRaceMode(): void {
    this.isMultiplayer = false;
    this.isStuntMode = false;
    this.isRaceMode = true;
    this.inMenu = false;
    this.raceElapsed = 0;
    this.raceFinished = false;
    this.racePlayerLastLap = 1;
    this.raceActorProgress.clear();
    this.raceBotWpIndex.clear();
    this.raceFinishOrder = [];

    this.menuOverlay.classList.add('hidden');
    this.stuntClearOverlay.classList.add('hidden');
    this.winnerOverlay.classList.add('hidden');
    this.fallBanner.classList.add('hidden');
    this.fallBannerActions.classList.add('hidden');
    this.spectateActionsEl.classList.add('hidden');
    this.hudOverlay.classList.remove('hidden');
    this.hudInfoBtn.classList.add('hidden');
    this.exitRoomBtn.classList.remove('hidden');
    this.warmupActionsEl.classList.remove('hidden');
    this.mobileControls.setStuntMode(false);

    // Hide battle arena & show race course
    this.arenaScene.setPlatformVisible(false);
    this.arenaScene.setWarmupBarriersVisible(false);
    this.physics.setArenaEnabled(false);
    this.physics.setWarmupWallsEnabled(false);
    this.powerUps.reset();
    this.killFeedEl.innerHTML = '';

    this.raceCourse.reset();
    this.raceCourse.setVisible(true);

    // Ensure player & 5 bots use race-exclusive cars (no heavy trucks)
    if (!RACE_VEHICLE_IDS.includes(this.selectedVehicleId as RaceVehicleClassId)) {
      this.selectedVehicleId = 'sports_car';
    }
    const player = this.actors[0];
    if (player && player.classId !== this.selectedVehicleId) {
      void this.rebuildActorClass(player, this.selectedVehicleId);
    }
    for (let i = 1; i < 6 && i < this.actors.length; i++) {
      const bot = this.actors[i];
      if (!RACE_VEHICLE_IDS.includes(bot.classId as RaceVehicleClassId)) {
        const pick = RACE_VEHICLE_IDS[i % RACE_VEHICLE_IDS.length];
        void this.rebuildActorClass(bot, pick);
      }
    }

    this.placeRacersOnGrid();
    this.matchPhase = 'warmup';
    this.aliveCountEl.textContent = `LAP 1 / ${RaceCourse.TOTAL_LAPS}  |  POS: 1 / 6`;
    this.phaseStatusEl.textContent = 'PICK A RACE CAR & HIT READY!';
    this.matchTimerEl.textContent = '00:00';
    this.raceStandingsPill.classList.remove('hidden');
    this.raceMinimapCanvas.classList.remove('hidden');
    this.renderGarageCards();
    this.openGarage();
  }

  private computeRaceBotInput(actor: VehicleActor): InputState {
    if (this.raceBotWaypoints.length === 0) {
      return { throttle: 0, steer: 0, drift: false, nitro: false, horn: false };
    }
    const pos = actor.controller.body.translation();
    let wpIdx = this.raceBotWpIndex.get(actor.id) ?? 0;
    const wp = this.raceBotWaypoints[wpIdx];
    const dist = Math.hypot(wp.x - pos.x, wp.z - pos.z);
    if (dist < 14) {
      wpIdx = (wpIdx + 1) % this.raceBotWaypoints.length;
      this.raceBotWpIndex.set(actor.id, wpIdx);
    }
    const target = this.raceBotWaypoints[wpIdx];
    const rot = actor.controller.body.rotation();
    this.tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.tmpQuat);
    const curYaw = Math.atan2(fwd.x, fwd.z);
    const desiredYaw = Math.atan2(target.x - pos.x, target.z - pos.z);
    let diff = desiredYaw - curYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    const steer = THREE.MathUtils.clamp(diff * 1.9, -1, 1);
    const sharpTurn = Math.abs(diff) > 0.65;
    const useNitro = !sharpTurn && actor.controller.nitroFuel > 35;
    return {
      throttle: sharpTurn ? 0.72 : 1,
      steer,
      drift: Math.abs(diff) > 0.95,
      nitro: useNitro,
      horn: false,
    };
  }

  private drawRaceMinimap(racers: VehicleActor[]): void {
    const canvas = this.raceMinimapCanvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 0.54;

    ctx.clearRect(0, 0, w, h);

    // Clip to circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.48, 0, Math.PI * 2);
    ctx.clip();

    // Draw closed track loop
    const pts = this.raceBotWaypoints;
    if (pts.length > 2) {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = cx + pts[i].x * scale;
        const py = cy + pts[i].z * scale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // Draw opponent dots first, then player dot on top
    for (const r of racers) {
      if (r.isPlayer) continue;
      const p = r.controller.body.translation();
      ctx.beginPath();
      ctx.arc(cx + p.x * scale, cy + p.z * scale, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#ff6b81';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    const player = racers.find((r) => r.isPlayer);
    if (player) {
      const p = player.controller.body.translation();
      ctx.beginPath();
      ctx.arc(cx + p.x * scale, cy + p.z * scale, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd32a';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    ctx.restore();
  }

  private exitSoloToMenu(): void {
    this.inMenu = true;
    this.audio.stopVehicleLoops();
    if (this.isStuntMode) {
      this.isStuntMode = false;
      this.stuntCourse.clear();
      this.stuntClearOverlay.classList.add('hidden');
      this.arenaScene.setPlatformVisible(true);
      this.physics.setArenaEnabled(true);
      this.mobileControls.setStuntMode(false);
    }
    if (this.isRaceMode) {
      this.isRaceMode = false;
      this.raceCourse.setVisible(false);
      this.raceStandingsPill.classList.add('hidden');
      this.raceMinimapCanvas.classList.add('hidden');
      this.arenaScene.setPlatformVisible(true);
      this.physics.setArenaEnabled(true);
    }
    this.resetMatch();
    this.exitRoomBtn.classList.add('hidden');
    this.hudOverlay.classList.add('hidden');
    this.menuOverlay.classList.remove('hidden');
  }

  private updateMultiplayerFrame(frameDt: number, playerInput: InputState): void {
    const room = this.mp.room;
    if (!room || !room.state) return;
    const state = room.state as {
      roomCode: string;
      hostId: string;
      locked: boolean;
      fillBots: boolean;
      phase: MatchPhase;
      countdownLabel: string;
      matchTimeLeft: number;
      arenaScale: number;
      eventBanner: string;
      winnerName: string;
      players: Map<
        string,
        {
          id: string;
          name: string;
          classId: VehicleClassId;
          ready: boolean;
          alive: boolean;
          isSpectator: boolean;
          kills: number;
          rank: number;
          x: number;
          y: number;
          z: number;
          qx: number;
          qy: number;
          qz: number;
          qw: number;
          speed: number;
          nitroFuel: number;
          steer: number;
          isDrifting: boolean;
          isBraking: boolean;
          isNitroActive: boolean;
          hasShield: boolean;
          auraColor: number;
        }
      >;
      powerups: Map<string, { id: string; type: PowerUpType; x: number; z: number }>;
    };
    if (!state.players || !state.powerups) return;

    const allowDrive = state.phase === 'warmup' || state.phase === 'playing';
    this.mp.sendInput(
      allowDrive
        ? playerInput
        : { throttle: 0, steer: 0, drift: false, nitro: false, horn: false }
    );

    if (state.roomCode && !this.roomCodePill.textContent?.startsWith('✅')) {
      this.roomCodePill.textContent = `📋 INVITE: ${state.roomCode} (Copy)`;
    }

    const isHost = state.hostId === room.sessionId;
    this.lockRoomBtn.classList.toggle('hidden', !isHost || state.phase !== 'warmup');
    this.fillBotsBtn.classList.toggle('hidden', !isHost || state.phase !== 'warmup');
    if (isHost) {
      this.lockRoomBtn.textContent = state.locked ? '🔒 LOCKED' : '🔓 OPEN';
      this.lockRoomBtn.classList.toggle('locked', state.locked);
      this.fillBotsBtn.textContent = state.fillBots ? '🤖 BOTS: ON' : '🤖 BOTS: OFF';
      this.fillBotsBtn.classList.toggle('locked', state.fillBots);
    }

    this.matchTimeLeft = state.matchTimeLeft;
    this.updateTimerHud();
    this.arenaScene.setArenaScale(state.arenaScale);
    this.arenaScene.setWarmupBarriersVisible(state.phase === 'warmup' || state.phase === 'countdown');

    if (state.countdownLabel) {
      this.countdownEl.textContent = state.countdownLabel;
      this.countdownEl.classList.remove('hidden', 'begin');
      if (state.countdownLabel === 'BEGIN!') this.countdownEl.classList.add('begin');
    } else {
      this.countdownEl.classList.add('hidden');
    }

    if (state.eventBanner) {
      this.eventBannerEl.textContent = state.eventBanner;
      this.eventBannerEl.classList.remove('hidden');
      this.arenaScene.setFloorTint(
        state.eventBanner.includes('SLIPPERY') ? 0x9be2ff : 0xffffff
      );
    } else {
      this.eventBannerEl.classList.add('hidden');
      this.arenaScene.setFloorTint(0xffffff);
    }

    // Sync lobby chips & ready button
    const activeIds = new Set<string>();
    let aliveCount = 0;
    let totalCount = 0;
    const localPlayerState = state.players.get(room.sessionId) ?? null;
    const chipHtml: string[] = [];

    state.players.forEach((p, id) => {
      if (p.isSpectator) return;
      activeIds.add(id);
      totalCount += 1;
      if (p.alive) aliveCount += 1;
      chipHtml.push(
        `<span class="lobby-player-chip${p.ready ? ' ready' : ''}">${p.name}${p.ready ? ' ✅' : ''}</span>`
      );

      let view = this.remoteViews.get(id);
      if (!view || view.classId !== p.classId) {
        if (view) this.arenaScene.scene.remove(view.visual.root);
        const cfg = VEHICLE_CONFIGS[p.classId] || VEHICLE_CONFIGS[DEFAULT_VEHICLE_ID];
        const visual = new VehicleVisual(cfg, this.assetLoader, p.name, id === room.sessionId);
        this.arenaScene.scene.add(visual.root);
        view = {
          id,
          name: p.name,
          classId: p.classId,
          visual,
          targetPos: new THREE.Vector3(p.x, p.y, p.z),
          targetQuat: new THREE.Quaternion(p.qx, p.qy, p.qz, p.qw),
          initialized: false,
        };
        this.remoteViews.set(id, view);
      }

      view.visual.root.visible = p.alive;
      view.targetPos.set(p.x, p.y, p.z);
      view.targetQuat.set(p.qx, p.qy, p.qz, p.qw);

      if (!view.initialized) {
        view.visual.root.position.copy(view.targetPos);
        view.visual.root.quaternion.copy(view.targetQuat);
        view.initialized = true;
      } else {
        const alpha = 1 - Math.exp(-18 * frameDt);
        view.visual.root.position.lerp(view.targetPos, alpha);
        view.visual.root.quaternion.slerp(view.targetQuat, alpha);
      }

      view.visual.update(
        frameDt,
        p.speed,
        p.steer,
        p.isNitroActive,
        p.isDrifting,
        p.isBraking,
        p.hasShield,
        p.auraColor ? p.auraColor : null
      );
    });

    for (const [id, view] of this.remoteViews.entries()) {
      if (!activeIds.has(id)) {
        this.arenaScene.scene.remove(view.visual.root);
        this.remoteViews.delete(id);
      }
    }

    this.aliveCountEl.textContent = `ALIVE: ${aliveCount} / ${totalCount}`;

    let lobbyKey = `${state.phase}|${state.hostId}|`;
    state.players.forEach((p, id) => {
      lobbyKey += `${id}:${p.name}:${p.ready}:${p.isSpectator};`;
    });
    if (lobbyKey !== this.lastLobbyRenderKey) {
      this.lastLobbyRenderKey = lobbyKey;
      this.lobbyPlayersListEl.innerHTML = '';
      state.players.forEach((p, id) => {
        const chip = document.createElement('span');
        chip.className = `lobby-player-chip${p.ready ? ' ready' : ''}`;
        const hostTag = id === state.hostId ? '👑 HOST · ' : '';
        const specTag = p.isSpectator ? ' (SPECTATOR)' : '';
        chip.textContent = `${hostTag}${p.name}${specTag}${!p.isSpectator && p.ready ? ' ✅' : ''}`;
        if (isHost && id !== room.sessionId) {
          const kickBtn = document.createElement('button');
          kickBtn.className = 'kick-chip-btn';
          kickBtn.type = 'button';
          kickBtn.title = `Kick ${p.name}`;
          kickBtn.textContent = '✕';
          kickBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.mp.sendKick(id);
          });
          chip.appendChild(kickBtn);
        }
        this.lobbyPlayersListEl.appendChild(chip);
      });
    }
    this.warmupActionsEl.classList.toggle(
      'hidden',
      state.phase !== 'warmup' || Boolean(localPlayerState?.isSpectator)
    );

    if (state.phase === 'warmup') {
      this.phaseStatusEl.textContent = 'WARM-UP — ALL PLAYERS READY TO START!';
      this.readyBtn.textContent = localPlayerState?.ready ? 'CANCEL READY' : 'READY TO BATTLE!';
      this.winnerOverlay.classList.add('hidden');
      this.fallBanner.classList.add('hidden');
    this.fallBannerActions.classList.add('hidden');
    this.spectateActionsEl.classList.add('hidden');
    } else if (state.phase === 'countdown') {
      this.phaseStatusEl.textContent = 'GET READY!';
    } else if (state.phase === 'playing') {
      this.phaseStatusEl.textContent = 'BATTLE! PUSH THEM OFF!';
    } else if (state.phase === 'ended') {
      this.winnerNameEl.textContent = state.winnerName || 'MATCH OVER!';
      const rank = localPlayerState?.rank ?? 1;
      const kills = localPlayerState?.kills ?? 0;
      this.winnerStatsEl.textContent = `Rank: #${rank}   |   KOs: ${kills}`;
      this.winnerOverlay.classList.remove('hidden');
      this.fallBanner.classList.add('hidden');
    this.fallBannerActions.classList.add('hidden');
    this.spectateActionsEl.classList.add('hidden');
    }

    // Sync powerups
    const puList: Array<{ id: string; type: PowerUpType; x: number; z: number }> = [];
    state.powerups.forEach((pu) => {
      puList.push({ id: pu.id, type: pu.type, x: pu.x, z: pu.z });
    });
    this.powerUps.syncServerPowerUps(puList, frameDt);

    // Camera, HUD & audio for local multiplayer vehicle
    const localView = this.remoteViews.get(room.sessionId);
    if (localPlayerState && localPlayerState.alive && localView) {
      const cfg = VEHICLE_CONFIGS[localPlayerState.classId] || VEHICLE_CONFIGS[DEFAULT_VEHICLE_ID];
      let nearestOtherDriveStrength = 0;
      state.players.forEach((other, id) => {
        if (id === room.sessionId || !other.alive || other.speed < 2.0) return;
        const dist = Math.hypot(other.x - localPlayerState!.x, other.z - localPlayerState!.z);
        const s = Math.max(0, 1 - dist / 38) * Math.min(1, other.speed / 18);
        if (s > nearestOtherDriveStrength) nearestOtherDriveStrength = s;
      });

      this.audio.updateVehicleAudio(
        frameDt,
        localPlayerState.speed,
        cfg.maxSpeed,
        Math.abs(playerInput.throttle) > 0.05 && allowDrive,
        localPlayerState.isDrifting,
        localPlayerState.isBraking,
        localPlayerState.isNitroActive,
        playerInput.horn,
        cfg.hornType,
        nearestOtherDriveStrength
      );
      this.chaseCamera.update(
        frameDt,
        localView.visual.root.position,
        localView.visual.root.quaternion,
        localPlayerState.speed,
        localView.visual.root.position.y < -1.5
      );
      this.hudSpeed.textContent = String(Math.round(localPlayerState.speed * 3.6));
      this.hudNitro.style.width = `${Math.max(0, Math.min(100, localPlayerState.nitroFuel))}%`;
      this.fallBanner.classList.add('hidden');
    this.fallBannerActions.classList.add('hidden');
    this.spectateActionsEl.classList.add('hidden');
    } else {
      if (state.phase === 'playing') this.fallBanner.classList.remove('hidden');
      this.spectatorAngle += frameDt * 0.25;
      this.chaseCamera.updateSpectator(frameDt, this.spectatorAngle);
      this.hudSpeed.textContent = '0';
    }

    this.arenaScene.update(frameDt);
    this.renderer.render(this.arenaScene.scene, this.chaseCamera.camera);
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    const frameDt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;
    this.accumulator += frameDt;

    if (this.toastTimer > 0) {
      this.toastTimer -= frameDt;
      if (this.toastTimer <= 0) this.powerupToastEl.classList.add('hidden');
    }

    const kbInput = this.input.getState();
    const playerInput = this.inMenu
      ? kbInput
      : this.mobileControls.mergeInto(kbInput, frameDt);

    if (this.isMultiplayer) {
      this.updateMultiplayerFrame(frameDt, playerInput);
      return;
    }

    const fixedDt = ARENA_CONFIG.fixedTimestep;

    if (this.isStuntMode) {
      if (!this.stuntCleared) {
        this.stuntElapsed += frameDt;
        const total = Math.floor(this.stuntElapsed);
        const mins = Math.floor(total / 60);
        const secs = total % 60;
        this.matchTimerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      }
      const player = this.actors[0];
      const stuntInput: InputState = this.stuntCleared
        ? { throttle: 0, steer: 0, drift: false, nitro: false, horn: false, jump: false }
        : playerInput;

      while (this.accumulator >= fixedDt) {
        if (player?.alive) {
          player.controller.step(stuntInput, fixedDt);
          if (!this.stuntCleared) {
            this.stuntCourse.step(
              fixedDt,
              player.controller,
              () => this.showToast('🚩 CHECKPOINT SAVED!'),
              () => this.showToast('⚡ BOOST PAD!'),
              () => {
                if (this.stuntCleared) return;
                this.stuntCleared = true;
                this.audio.stopVehicleLoops();
                this.stuntClearTitle.textContent = `LEVEL ${this.stuntLevel} CLEARED!`;
                this.stuntClearTime.textContent = `TIME: ${this.matchTimerEl.textContent}`;
                this.stuntClearOverlay.classList.remove('hidden');
              }
            );
          }
        }
        this.physics.step();
        this.accumulator -= fixedDt;
      }

      if (player?.alive) {
        this.syncActorVisual(player);
        const telemetry = player.controller.getTelemetry();
        player.visual.update(
          frameDt,
          telemetry.speed,
          stuntInput.steer,
          player.controller.isNitroActive,
          player.controller.isDrifting,
          player.controller.isBraking,
          false,
          null
        );
        if (telemetry.position.y < this.stuntCourse.minFallY && !this.stuntCleared) {
          this.audio.playFall();
          this.stuntFallCount += 1;
          this.stuntStuckTimer = 0;
          this.showToast(
            this.stuntFallCount >= 2
              ? this.mobileControls.isMobileDevice
                ? '💡 TIP: Hit cyan Boost Pad + hold ⚡ NITRO before ramps!'
                : '💡 TIP: Hit cyan Boost Pad + hold NITRO (Space) before ramps!'
              : '↩️ RESPAWNED AT CHECKPOINT'
          );
          player.controller.reset(this.stuntCourse.respawnPos, this.stuntCourse.respawnYaw);
          this.syncActorVisual(player);
          this.chaseCamera.snapTo(player.visual.root.position, player.visual.root.quaternion);
        } else {
          // Stuck hint detector
          if (!this.stuntCleared && Math.abs(stuntInput.throttle) > 0.1 && telemetry.speed < 1.8) {
            this.stuntStuckTimer += frameDt;
            if (this.stuntStuckTimer >= 2.6) {
              this.stuntStuckTimer = -4.0; // cooldown before repeating hint
              this.showToast(
                this.mobileControls.isMobileDevice
                  ? '💡 STUCK? Tap ↩️ RETRY or 🦘 JUMP!'
                  : '💡 STUCK? Press R for Checkpoint, or F to Jump!'
              );
            }
          } else if (telemetry.speed >= 2.5) {
            this.stuntStuckTimer = 0;
          }
          this.tmpPos.set(telemetry.position.x, telemetry.position.y, telemetry.position.z);
          this.tmpQuat.copy(player.visual.root.quaternion);
          this.chaseCamera.update(
            frameDt,
            this.tmpPos,
            this.tmpQuat,
            telemetry.speed,
            telemetry.position.y < -4
          );
        }
        this.audio.updateVehicleAudio(
          frameDt,
          telemetry.speed,
          telemetry.maxSpeed,
          Math.abs(stuntInput.throttle) > 0.05 && !this.stuntCleared,
          player.controller.isDrifting,
          player.controller.isBraking,
          player.controller.isNitroActive,
          stuntInput.horn,
          player.controller.config.hornType,
          0
        );
        this.hudSpeed.textContent = String(Math.round(telemetry.speed * 3.6));
        this.hudNitro.style.width = `${Math.max(0, Math.min(100, telemetry.nitroFuel))}%`;
      }
      this.arenaScene.update(frameDt);
      this.renderer.render(this.arenaScene.scene, this.chaseCamera.camera);
      return;
    }

    if (this.isRaceMode) {
      this.updateCountdown(frameDt);
      this.raceCourse.update(frameDt);

      const canDrive = this.matchPhase === 'playing' && !this.raceFinished;
      if (canDrive) {
        this.raceElapsed += frameDt;
        const total = Math.floor(this.raceElapsed);
        const mins = Math.floor(total / 60);
        const secs = total % 60;
        this.matchTimerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      }

      const raceInputs = new Map<VehicleActor, InputState>();
      for (const actor of this.actors) {
        if (!actor.alive) continue;
        if (!canDrive) {
          raceInputs.set(actor, { throttle: 0, steer: 0, drift: false, nitro: false, horn: false });
        } else if (actor.isPlayer) {
          raceInputs.set(actor, playerInput);
        } else {
          raceInputs.set(actor, this.computeRaceBotInput(actor));
        }
      }

      while (this.accumulator >= fixedDt) {
        for (const actor of this.actors) {
          if (!actor.alive) continue;
          const pos = actor.controller.body.translation();
          actor.controller.envOnGrass = !this.raceCourse.isOnAsphalt(pos.x, pos.z);
          const inp = raceInputs.get(actor) ?? { throttle: 0, steer: 0, drift: false, nitro: false, horn: false };
          actor.controller.step(inp, fixedDt);

          if (canDrive) {
            const picked = this.raceCourse.checkPowerUpCollection(pos.x, pos.z);
            if (picked) {
              const def = RACE_POWERUP_DEFS[picked];
              if (picked === 'speed_boost') {
                actor.controller.effects.speed_boost = def.durationSec;
              } else if (picked === 'nitro_refill') {
                actor.controller.nitroFuel = actor.controller.config.nitroMaxFuel;
              } else if (picked === 'shield') {
                actor.controller.effects.shield = def.durationSec;
              } else if (picked === 'giant_bumper') {
                actor.controller.effects.giant_bumper = def.durationSec;
              } else if (picked === 'shockwave') {
                for (const other of this.actors) {
                  if (other === actor || !other.alive) continue;
                  const oPos = other.controller.body.translation();
                  const dx = oPos.x - pos.x;
                  const dz = oPos.z - pos.z;
                  const dist = Math.hypot(dx, dz);
                  if (dist > 0.1 && dist < 16) {
                    const force = (1 - dist / 16) * 28;
                    other.controller.applyKnockback((dx / dist) * force, 4, (dz / dist) * force, 0.35, actor.id);
                  }
                }
              }
              if (actor.isPlayer) {
                this.showToast(`${def.icon} ${def.label}`);
              }
            }

            const lapRes = this.raceCourse.updateLapProgress(actor.id, pos.x, pos.z);
            this.raceActorProgress.set(actor.id, lapRes);
            if (lapRes.finished && !this.raceFinishOrder.includes(actor.id)) {
              this.raceFinishOrder.push(actor.id);
              const place = this.raceFinishOrder.length;
              if (place <= 3) {
                const medal = ['🥇', '🥈', '🥉'][place - 1];
                this.showToast(`${medal} ${actor.isPlayer ? 'YOU' : actor.name} finished #${place}!`);
              }
              if ((actor.isPlayer || this.raceFinishOrder.length >= 3) && !this.raceFinished) {
                this.raceFinished = true;
                this.matchPhase = 'ended';
                this.audio.stopVehicleLoops();
              }
            }
            if (actor.isPlayer && !lapRes.finished && lapRes.lap > this.racePlayerLastLap) {
              this.racePlayerLastLap = lapRes.lap;
              this.showToast(
                lapRes.lap === RaceCourse.TOTAL_LAPS
                  ? '🔥 FINAL LAP!'
                  : `🏁 LAP ${lapRes.lap} / ${RaceCourse.TOTAL_LAPS}!`
              );
            }
          }
        }
        this.physics.step(canDrive ? this.handleVehicleCollision : undefined);
        this.accumulator -= fixedDt;
      }

      // Update race standings HUD (finished racers lock in finishOrder, others sort by progress)
      const racers = this.actors.filter((a) => a.alive);
      racers.sort((a, b) => {
        const fa = this.raceFinishOrder.indexOf(a.id);
        const fb = this.raceFinishOrder.indexOf(b.id);
        if (fa !== -1 && fb !== -1) return fa - fb;
        if (fa !== -1) return -1;
        if (fb !== -1) return 1;
        const pa = this.raceActorProgress.get(a.id)?.progress ?? 0;
        const pb = this.raceActorProgress.get(b.id)?.progress ?? 0;
        return pb - pa;
      });
      const player = this.actors[0];
      const playerPosIdx = Math.max(1, racers.indexOf(player) + 1);
      const playerLap = Math.min(RaceCourse.TOTAL_LAPS, this.raceActorProgress.get(player?.id ?? '')?.lap ?? 1);
      this.aliveCountEl.textContent = `LAP ${playerLap} / ${RaceCourse.TOTAL_LAPS}  |  POS: ${playerPosIdx} / ${racers.length}`;

      const top3 = racers
        .slice(0, 3)
        .map((r, idx) => `${['🥇', '🥈', '🥉'][idx]} ${r.isPlayer ? 'YOU' : r.name}`)
        .join('   ');
      this.raceStandingsPill.textContent = `${top3}   |   YOU: #${playerPosIdx}`;
      this.drawRaceMinimap(racers);

      if (this.raceFinished && this.winnerOverlay.classList.contains('hidden')) {
        const ordinal = ['1st', '2nd', '3rd', '4th', '5th', '6th'][playerPosIdx - 1] ?? `#${playerPosIdx}`;
        const podiumText = racers
          .slice(0, 3)
          .map((r, idx) => `${['🥇', '🥈', '🥉'][idx]} ${r.isPlayer ? 'YOU' : r.name}`)
          .join('  •  ');
        this.winnerNameEl.textContent = playerPosIdx === 1 ? '🏆 YOU WIN THE RACE!' : `RACE FINISHED! (YOU: ${ordinal})`;
        this.winnerStatsEl.textContent = `${podiumText}   |   Time: ${this.matchTimerEl.textContent}`;
        this.winnerOverlay.classList.remove('hidden');
      }

      for (const actor of racers) {
        this.syncActorVisual(actor);
        const inp = raceInputs.get(actor) ?? { throttle: 0, steer: 0, drift: false, nitro: false, horn: false };
        const t = actor.controller.getTelemetry();
        actor.visual.update(
          frameDt,
          t.speed,
          inp.steer,
          actor.controller.isNitroActive,
          actor.controller.isDrifting,
          actor.controller.isBraking,
          false,
          null
        );
      }

      if (player?.alive) {
        const t = player.controller.getTelemetry();
        const rot = player.controller.body.rotation();
        this.tmpPos.set(t.position.x, t.position.y, t.position.z);
        this.tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
        this.chaseCamera.update(frameDt, this.tmpPos, this.tmpQuat, t.speed, false);
        this.audio.updateVehicleAudio(
          frameDt,
          t.speed,
          t.maxSpeed,
          Math.abs(playerInput.throttle) > 0.05 && canDrive,
          player.controller.isDrifting,
          player.controller.isBraking,
          player.controller.isNitroActive,
          playerInput.horn,
          player.controller.config.hornType,
          0
        );
        this.hudSpeed.textContent = String(Math.round(t.speed * 3.6));
        this.hudNitro.style.width = `${Math.max(0, Math.min(100, t.nitroFuel))}%`;
        if (canDrive && player.controller.envOnGrass && player.controller.effects.speed_boost <= 0) {
          this.phaseStatusEl.textContent = '🌿 OFF-ROAD GRASS — SLOWED!';
        } else if (canDrive) {
          this.phaseStatusEl.textContent = '🏎️ RACE! STAY ON ASPHALT!';
        }
      }

      this.arenaScene.update(frameDt);
      this.renderer.render(this.arenaScene.scene, this.chaseCamera.camera);
      return;
    }

    this.updateCountdown(frameDt);
    this.updateArenaEventsAndShrink(frameDt);
    this.powerUps.update(
      frameDt,
      (ARENA_CONFIG.size * this.arenaScale) / 2,
      this.matchPhase === 'playing'
    );

    const actorInputs = new Map<VehicleActor, InputState>();

    const allowDrive = !this.inMenu && (this.matchPhase === 'warmup' || this.matchPhase === 'playing');

    for (const actor of this.actors) {
      if (!actor.alive) continue;
      if (!allowDrive) {
        actorInputs.set(actor, { throttle: 0, steer: 0, drift: false, nitro: false, horn: false });
      } else if (actor.isPlayer) {
        actorInputs.set(actor, playerInput);
      } else if (actor.ai) {
        const opponents = this.actors
          .filter((o) => o !== actor && o.alive)
          .map((o) => o.controller);
        const humanPlayer = this.actors[0]?.alive ? this.actors[0].controller : null;
        const matchProgress = Math.max(0, Math.min(1, (120 - this.matchTimeLeft) / 120));
        actorInputs.set(
          actor,
          actor.ai.computeInput(
            actor.controller,
            opponents,
            frameDt,
            this.arenaScale,
            humanPlayer,
            matchProgress
          )
        );
      }
    }

    while (this.accumulator >= fixedDt) {
      for (const actor of this.actors) {
        if (!actor.alive) continue;
        const inp = actorInputs.get(actor);
        if (inp) actor.controller.step(inp, fixedDt);
      }
      this.physics.step(this.handleVehicleCollision);
      this.accumulator -= fixedDt;
    }

    // Sync visuals, power-up pickups, & check eliminations
    for (const actor of this.actors) {
      if (!actor.alive) continue;
      this.syncActorVisual(actor);

      const telemetry = actor.controller.getTelemetry();
      const inp = actorInputs.get(actor)!;
      const fx = actor.controller.effects;
      const auraColor =
        fx.giant_bumper > 0
          ? 0xff6b81
          : fx.heavyweight > 0
            ? 0xa4b0be
            : fx.slippery_tyres > 0
              ? 0x70a1ff
              : null;

      actor.visual.update(
        frameDt,
        telemetry.speed,
        inp.steer,
        actor.controller.isNitroActive,
        actor.controller.isDrifting,
        actor.controller.isBraking,
        fx.shield > 0,
        auraColor
      );

      if (this.matchPhase === 'playing') {
        const picked = this.powerUps.checkPickup(
          telemetry.position.x,
          telemetry.position.y,
          telemetry.position.z
        );
        if (picked) {
          this.applyPowerUp(actor, picked);
        }
        if (telemetry.position.y < ARENA_CONFIG.eliminationY) {
          this.eliminateActor(actor);
        }
      }
    }

    const player = this.actors[0];
    const pPos = player.controller.body.translation();
    let nearestOtherDriveStrength = 0;
    for (const actor of this.actors) {
      if (actor.isPlayer || !actor.alive) continue;
      const lv = actor.controller.body.linvel();
      const spd = Math.hypot(lv.x, lv.z);
      if (spd < 2.0) continue;
      const ap = actor.controller.body.translation();
      const dist = Math.hypot(ap.x - pPos.x, ap.z - pPos.z);
      const strength = Math.max(0, 1 - dist / 38) * Math.min(1, spd / 18);
      if (strength > nearestOtherDriveStrength) nearestOtherDriveStrength = strength;
    }

    if (this.inMenu) {
      this.spectatorAngle += frameDt * 0.22;
      this.chaseCamera.updateSpectator(frameDt, this.spectatorAngle);
    } else if (player.alive) {
      const telemetry = player.controller.getTelemetry();
      this.audio.updateVehicleAudio(
        frameDt,
        telemetry.speed,
        telemetry.maxSpeed,
        Math.abs(playerInput.throttle) > 0.05 && allowDrive,
        player.controller.isDrifting,
        player.controller.isBraking,
        player.controller.isNitroActive,
        playerInput.horn,
        player.controller.config.hornType,
        nearestOtherDriveStrength
      );
      this.tmpPos.set(telemetry.position.x, telemetry.position.y, telemetry.position.z);
      this.tmpQuat.copy(player.visual.root.quaternion);
      this.chaseCamera.update(
        frameDt,
        this.tmpPos,
        this.tmpQuat,
        telemetry.speed,
        telemetry.position.y < -1.5
      );
      this.hudSpeed.textContent = String(Math.round(telemetry.speed * 3.6));
      this.hudNitro.style.width = `${Math.max(0, Math.min(100, telemetry.nitroFuel))}%`;
    } else {
      this.spectatorAngle += frameDt * 0.25;
      this.chaseCamera.updateSpectator(frameDt, this.spectatorAngle);
      this.hudSpeed.textContent = '0';
    }

    this.arenaScene.update(frameDt);
    this.renderer.render(this.arenaScene.scene, this.chaseCamera.camera);
  };

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.chaseCamera.setAspect(w / h);
  };

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this.handleGlobalKey);
    window.removeEventListener('resize', this.handleResize);
    this.input.dispose();
    this.audio.dispose();
    this.physics.dispose();
    this.renderer.dispose();
  }
}
