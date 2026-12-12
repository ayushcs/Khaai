import { Room, type Client } from 'colyseus';
import {
  ARENA_CONFIG,
  DEFAULT_VEHICLE_ID,
  POWERUP_DEFS,
  POWERUP_TYPES,
  VEHICLE_CONFIGS,
  getSpawnPoints,
  type InputState,
  type PowerUpType,
  type VehicleClassId,
} from '@khaai/shared';
import { ServerPhysics, type ServerVehicleBody } from '../physics/ServerPhysics.js';
import { KhaaiRoomState, PlayerSchema, PowerUpSchema } from './KhaaiRoomState.js';

type ArenaEventType = 'earthquake' | 'slippery_floor' | 'low_gravity' | 'wind_gusts';

const EMPTY_INPUT: InputState = {
  throttle: 0,
  steer: 0,
  drift: false,
  nitro: false,
  horn: false,
};

export class KhaaiRoom extends Room<{ state: KhaaiRoomState }> {
  maxClients = 16; // Up to 8 active players + spectators
  private readonly maxPlayers = 8;
  private roomPassword = '';

  private physics!: ServerPhysics;
  private readonly vehicles = new Map<string, ServerVehicleBody>();
  private readonly colliderToPlayerId = new Map<number, string>();
  private readonly playerInputs = new Map<string, InputState>();
  private readonly collisionCooldowns = new Map<string, number>();

  private tickAccumulator = 0;
  private countdownTimer = 0;
  private lastCountdownStep = '';
  private beginBannerTimer = 0;

  private powerupSpawnTimer = 3.0;
  private nextPowerupId = 1;

  private eventCooldown = 18;
  private pendingEvent: ArenaEventType | null = null;
  private pendingEventWarnTimer = 0;
  private activeEvent: ArenaEventType | null = null;
  private activeEventTimer = 0;
  private windDirX = 1;
  private windDirZ = 0;

  async onCreate(options: { roomCode?: string }): Promise<void> {
    this.setState(new KhaaiRoomState());
    this.state.roomCode =
      options?.roomCode?.toUpperCase() ||
      Math.random().toString(36).substring(2, 8).toUpperCase();

    this.physics = await ServerPhysics.create();
    void this.setMetadata({
      roomCode: this.state.roomCode,
      phase: this.state.phase,
      players: 0,
    });

    this.onMessage('input', (client, data: InputState) => {
      if (!data || typeof data.throttle !== 'number') return;
      this.playerInputs.set(client.sessionId, {
        throttle: Math.max(-1, Math.min(1, data.throttle)),
        steer: Math.max(-1, Math.min(1, data.steer)),
        drift: Boolean(data.drift),
        nitro: Boolean(data.nitro),
        horn: Boolean(data.horn),
      });
    });

    this.onMessage('selectCar', (client, data: { classId: VehicleClassId }) => {
      if (this.state.phase !== 'warmup') return;
      const p = this.state.players.get(client.sessionId);
      const oldV = this.vehicles.get(client.sessionId);
      if (!p || !oldV || !VEHICLE_CONFIGS[data?.classId]) return;

      const pos = oldV.body.translation();
      this.colliderToPlayerId.delete(oldV.collider.handle);
      this.physics.removeVehicle(oldV);

      const cfg = VEHICLE_CONFIGS[data.classId];
      const newV = this.physics.createVehicle(
        client.sessionId,
        cfg,
        { x: pos.x, y: Math.max(1.5, pos.y), z: pos.z },
        0
      );
      this.vehicles.set(client.sessionId, newV);
      this.colliderToPlayerId.set(newV.collider.handle, client.sessionId);
      p.classId = data.classId;
    });

    this.onMessage('ready', (client, data?: { ready?: boolean }) => {
      if (this.state.phase !== 'warmup') return;
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      p.ready = data?.ready !== undefined ? data.ready : !p.ready;

      const allPlayers = (Array.from(this.state.players.values()) as PlayerSchema[]).filter(
        (pl) => !pl.isBot
      );
      const allReady = allPlayers.length >= 1 && allPlayers.every((pl) => pl.ready);
      if (allReady) {
        this.startCountdown();
      }
    });

    this.onMessage('toggleFillBots', (client) => {
      if (client.sessionId !== this.state.hostId || this.state.phase !== 'warmup') return;
      this.state.fillBots = !this.state.fillBots;
    });

    this.onMessage('rematch', () => {
      if (this.state.phase === 'ended' || this.state.phase === 'playing') {
        this.resetToWarmup();
      }
    });

    this.onMessage('toggleLock', (client, data?: { password?: string }) => {
      if (client.sessionId !== this.state.hostId) return;
      const nextPwd = (data?.password ?? '').trim();
      if (nextPwd) {
        this.roomPassword = nextPwd;
        this.state.locked = true;
      } else {
        this.roomPassword = '';
        this.state.locked = false;
      }
      void this.setMetadata({
        roomCode: this.state.roomCode,
        phase: this.state.phase,
        players: this.getActivePlayerCount(),
        locked: this.state.locked,
      });
    });

    this.onMessage('kick', (client, data: { targetId?: string }) => {
      if (client.sessionId !== this.state.hostId) return;
      const targetId = data?.targetId;
      if (!targetId || targetId === client.sessionId) return;
      const targetClient = this.clients.find((c) => c.sessionId === targetId);
      if (targetClient) {
        targetClient.send('kicked', { reason: 'Kicked by host' });
        targetClient.leave(4000);
      }
    });

    this.setSimulationInterval((dtMs) => this.update(dtMs / 1000), 1000 / 60);
  }

  private getActivePlayerCount(): number {
    return (Array.from(this.state.players.values()) as PlayerSchema[]).filter(
      (p) => !p.isSpectator
    ).length;
  }

  onAuth(_client: Client, options: { password?: string }): boolean {
    if (this.state.locked && this.roomPassword) {
      if ((options?.password ?? '').trim() !== this.roomPassword) {
        throw new Error('Wrong or missing room password');
      }
    }
    return true;
  }

  onJoin(client: Client, options: { name?: string; classId?: VehicleClassId }): void {
    const activeCount = this.getActivePlayerCount();
    const isSpectator = activeCount >= this.maxPlayers;
    const spawns = getSpawnPoints(21, 8);
    const spawn = spawns[activeCount % spawns.length];
    const classId =
      options?.classId && VEHICLE_CONFIGS[options.classId]
        ? options.classId
        : DEFAULT_VEHICLE_ID;

    const player = new PlayerSchema();
    player.id = client.sessionId;
    player.name = (options?.name || `Player-${activeCount + 1}`).slice(0, 14);
    player.classId = classId;
    player.isSpectator = isSpectator;
    player.ready = isSpectator;
    player.x = spawn.position.x;
    player.y = spawn.position.y;
    player.z = spawn.position.z;
    player.alive = !isSpectator && this.state.phase === 'warmup';

    if (!this.state.hostId) {
      this.state.hostId = client.sessionId;
    }

    this.state.players.set(client.sessionId, player);
    if (!isSpectator) {
      const v = this.physics.createVehicle(
        client.sessionId,
        VEHICLE_CONFIGS[classId],
        spawn.position,
        spawn.yaw
      );
      this.vehicles.set(client.sessionId, v);
      this.colliderToPlayerId.set(v.collider.handle, client.sessionId);
      this.playerInputs.set(client.sessionId, { ...EMPTY_INPUT });
    }

    void this.setMetadata({
      roomCode: this.state.roomCode,
      phase: this.state.phase,
      players: this.getActivePlayerCount(),
      locked: this.state.locked,
    });
  }

  async onLeave(client: Client, code?: number): Promise<void> {
    // If host leaves or disconnects, close the room for everyone
    if (client.sessionId === this.state.hostId) {
      this.broadcast('roomClosed', { reason: 'Room got closed by the host.' });
      await this.disconnect();
      return;
    }

    const p = this.state.players.get(client.sessionId);
    if (p) p.connected = false;

    try {
      const consented = code === 4000 || code === 1000;
      if (consented || this.state.phase !== 'playing') {
        throw new Error('remove-now');
      }
      await this.allowReconnection(client, 8);
      if (p) p.connected = true;
    } catch {
      const v = this.vehicles.get(client.sessionId);
      if (v) {
        this.colliderToPlayerId.delete(v.collider.handle);
        this.physics.removeVehicle(v);
        this.vehicles.delete(client.sessionId);
      }
      this.playerInputs.delete(client.sessionId);
      this.state.players.delete(client.sessionId);
      void this.setMetadata({
        roomCode: this.state.roomCode,
        phase: this.state.phase,
        players: this.getActivePlayerCount(),
        locked: this.state.locked,
      });
    }
  }

  onDispose(): void {
    this.physics.dispose();
  }

  private respawnAllToRing(): void {
    const spawns = getSpawnPoints(21, 8);
    let i = 0;
    this.state.players.forEach((p: PlayerSchema, id: string) => {
      if (p.isSpectator) {
        p.alive = false;
        p.ready = true;
        return;
      }
      const spawn = spawns[i % spawns.length];
      i++;
      p.alive = true;
      p.ready = false;
      p.kills = 0;
      p.rank = 1;
      const v = this.vehicles.get(id);
      if (v) {
        this.physics.resetVehicle(v, spawn.position, spawn.yaw);
        this.syncVehicleToSchema(v, p);
      }
    });
    this.collisionCooldowns.clear();
  }

  private spawnRemainingBots(): void {
    if (!this.state.fillBots) return;
    const botClasses: VehicleClassId[] = [
      'monster_truck',
      'sports_car',
      'indian_truck',
      'hatchback',
      'sports_car',
      'monster_truck',
      'indian_truck',
    ];
    const spawns = getSpawnPoints(21, 8);
    let botNum = 1;
    while (this.getActivePlayerCount() < this.maxPlayers) {
      const idx = this.getActivePlayerCount();
      const botId = `bot-${botNum++}`;
      const classId = botClasses[(idx - 1) % botClasses.length];
      const spawn = spawns[idx % spawns.length];

      const bot = new PlayerSchema();
      bot.id = botId;
      bot.name = `BOT-${botNum - 1}`;
      bot.classId = classId;
      bot.isBot = true;
      bot.ready = true;
      bot.alive = true;
      bot.x = spawn.position.x;
      bot.y = spawn.position.y;
      bot.z = spawn.position.z;
      this.state.players.set(botId, bot);

      const v = this.physics.createVehicle(botId, VEHICLE_CONFIGS[classId], spawn.position, spawn.yaw);
      this.vehicles.set(botId, v);
      this.colliderToPlayerId.set(v.collider.handle, botId);
      this.playerInputs.set(botId, { ...EMPTY_INPUT });
    }
  }

  private removeBots(): void {
    const botIds: string[] = [];
    this.state.players.forEach((p: PlayerSchema, id: string) => {
      if (p.isBot) botIds.push(id);
    });
    for (const id of botIds) {
      const v = this.vehicles.get(id);
      if (v) {
        this.colliderToPlayerId.delete(v.collider.handle);
        this.physics.removeVehicle(v);
        this.vehicles.delete(id);
      }
      this.playerInputs.delete(id);
      this.state.players.delete(id);
    }
  }

  private computeBotInput(botId: string, v: ServerVehicleBody): InputState {
    const pos = v.body.translation();
    const lv = v.body.linvel();
    const r = v.body.rotation();
    const fxRaw = 2 * (r.x * r.z + r.w * r.y);
    const fzRaw = 1 - 2 * (r.x * r.x + r.y * r.y);
    const fLen = Math.hypot(fxRaw, fzRaw) || 1;
    const fx = fxRaw / fLen;
    const fz = fzRaw / fLen;

    const halfSize = (ARENA_CONFIG.size * this.state.arenaScale) * 0.5;
    const safeLimit = Math.max(6, halfSize - 7.5);
    const dangerLimit = Math.max(4, halfSize - 4.5);
    const nearEdge = Math.abs(pos.x) > safeLimit || Math.abs(pos.z) > safeLimit;
    const inDanger = Math.abs(pos.x) > dangerLimit || Math.abs(pos.z) > dangerLimit;
    const movingOutward = pos.x * lv.x + pos.z * lv.z > 15;

    let tx = 0;
    let tz = 0;
    let wantsNitro = false;

    if (inDanger || (nearEdge && movingOutward)) {
      tx = 0;
      tz = 0;
      wantsNitro = v.nitroFuel > 15;
    } else {
      // Gradually ramp human targeting from 10% at match start to 25% as match progresses
      const matchProgress = Math.max(0, Math.min(1, (120 - this.state.matchTimeLeft) / 120));
      const targetThreshold = 1.0 + 1.5 * matchProgress; // 1.0..2.5 out of 10
      const botHash = botId.charCodeAt(botId.length - 1) % 10;
      let targetV: ServerVehicleBody | null = null;
      if (botHash < targetThreshold) {
        let bestHumanDist = Infinity;
        this.vehicles.forEach((other, otherId) => {
          const p = this.state.players.get(otherId);
          if (!p || p.isBot || !p.alive) return;
          const d = Math.hypot(other.body.translation().x - pos.x, other.body.translation().z - pos.z);
          if (d < bestHumanDist) {
            bestHumanDist = d;
            targetV = other;
          }
        });
      }
      if (!targetV) {
        let bestDist = Infinity;
        this.vehicles.forEach((other, otherId) => {
          if (otherId === botId || !this.state.players.get(otherId)?.alive) return;
          const op = other.body.translation();
          if (op.y < -2) return;
          const d = Math.hypot(op.x - pos.x, op.z - pos.z);
          if (d < bestDist) {
            bestDist = d;
            targetV = other;
          }
        });
      }
      if (targetV) {
        const tv = targetV as ServerVehicleBody;
        const op = tv.body.translation();
        const ov = tv.body.linvel();
        const dist = Math.hypot(op.x - pos.x, op.z - pos.z);
        const lead = Math.min(0.45, dist / 45);
        tx = Math.max(-safeLimit, Math.min(safeLimit, op.x + ov.x * lead));
        tz = Math.max(-safeLimit, Math.min(safeLimit, op.z + ov.z * lead));
        wantsNitro = dist > 6 && dist < 24 && v.nitroFuel > 25;
      }
    }

    const dx = tx - pos.x;
    const dz = tz - pos.z;
    const dLen = Math.hypot(dx, dz) || 1;
    const ndx = dx / dLen;
    const ndz = dz / dLen;
    const crossY = fz * ndx - fx * ndz;
    const dot = fx * ndx + fz * ndz;

    return {
      throttle: dot < -0.55 ? 0.55 : 1,
      steer: Math.max(-1, Math.min(1, crossY * 2.6)),
      drift: Math.abs(crossY) > 0.7 && Math.hypot(lv.x, lv.z) > 11,
      nitro: wantsNitro && dot > 0.8,
      horn: false,
    };
  }

  private startCountdown(): void {
    this.removeBots();
    this.spawnRemainingBots();
    this.respawnAllToRing();
    this.state.matchTimeLeft = 120;
    this.state.arenaScale = 1.0;
    this.physics.setArenaScale(1.0);
    this.clearArenaEvent();
    this.state.powerups.clear();
    this.powerupSpawnTimer = 3.0;
    this.state.winnerName = '';

    this.state.phase = 'countdown';
    this.countdownTimer = 3.2;
    this.lastCountdownStep = '';
    this.broadcast('countdownStart');
  }

  private resetToWarmup(): void {
    this.removeBots();
    this.respawnAllToRing();
    this.state.matchTimeLeft = 120;
    this.state.arenaScale = 1.0;
    this.physics.setArenaScale(1.0);
    this.clearArenaEvent();
    this.state.powerups.clear();
    this.state.winnerName = '';
    this.state.countdownLabel = '';
    this.state.phase = 'warmup';
    this.physics.setWarmupWallsEnabled(true);
  }

  private handleCollision = (handleA: number, handleB: number): void => {
    const idA = this.colliderToPlayerId.get(handleA);
    const idB = this.colliderToPlayerId.get(handleB);
    if (!idA || !idB || idA === idB) return;
    const pA = this.state.players.get(idA);
    const pB = this.state.players.get(idB);
    const vA = this.vehicles.get(idA);
    const vB = this.vehicles.get(idB);
    if (!pA || !pB || !vA || !vB || !pA.alive || !pB.alive) return;

    const pairKey = handleA < handleB ? `${handleA}:${handleB}` : `${handleB}:${handleA}`;
    const now = Date.now();
    if (now - (this.collisionCooldowns.get(pairKey) ?? 0) < 220) return;
    this.collisionCooldowns.set(pairKey, now);

    const posA = vA.body.translation();
    const posB = vB.body.translation();
    const velA = vA.body.linvel();
    const velB = vB.body.linvel();

    const dx = posB.x - posA.x;
    const dz = posB.z - posA.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist;
    const nz = dz / dist;
    const closingSpeed = Math.max(3, Math.abs((velA.x - velB.x) * nx + (velA.z - velB.z) * nz));

    const massA = vA.config.mass * (vA.effects.heavyweight > 0 ? 1.35 : 1);
    const massB = vB.config.mass * (vB.effects.heavyweight > 0 ? 1.35 : 1);
    const pushA = vA.config.pushPower * (vA.effects.giant_bumper > 0 ? 1.45 : 1);
    const pushB = vB.config.pushPower * (vB.effects.giant_bumper > 0 ? 1.45 : 1);
    const resA =
      vA.config.knockbackResistance *
      (vA.effects.heavyweight > 0 ? 1.55 : 1) *
      (vA.effects.shield > 0 ? 2.2 : 1);
    const resB =
      vB.config.knockbackResistance *
      (vB.effects.heavyweight > 0 ? 1.55 : 1) *
      (vB.effects.shield > 0 ? 2.2 : 1);

    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const baseDeltaV = Math.min(18, 8.5 + closingSpeed * 0.45);
    const dvOnB = clamp(baseDeltaV * clamp(Math.sqrt(massA / massB) * (pushA / resB), 0.65, 1.55), 10, 26);
    const dvOnA = clamp(baseDeltaV * clamp(Math.sqrt(massB / massA) * (pushB / resA), 0.65, 1.55), 10, 26);

    vB.body.applyImpulse(
      { x: nx * dvOnB * vB.config.mass, y: 2.2 * vB.config.mass, z: nz * dvOnB * vB.config.mass },
      true
    );
    vB.knockbackTimer = Math.max(vB.knockbackTimer, 0.34);
    vB.lastHitById = idA;
    vB.lastHitTime = now;

    vA.body.applyImpulse(
      { x: -nx * dvOnA * vA.config.mass, y: 2.2 * vA.config.mass, z: -nz * dvOnA * vA.config.mass },
      true
    );
    vA.knockbackTimer = Math.max(vA.knockbackTimer, 0.34);
    vA.lastHitById = idB;
    vA.lastHitTime = now;

    this.broadcast('collision', {
      x: (posA.x + posB.x) * 0.5,
      y: (posA.y + posB.y) * 0.5 + 0.4,
      z: (posA.z + posB.z) * 0.5,
      intensity: Math.min(1, closingSpeed / 25),
      players: [idA, idB],
    });
  };

  private clearArenaEvent(): void {
    this.pendingEvent = null;
    this.activeEvent = null;
    this.eventCooldown = 18;
    this.physics.setGravity(ARENA_CONFIG.gravity);
    this.state.eventBanner = '';
    this.vehicles.forEach((v) => {
      v.envSlipperyFloor = false;
    });
  }

  private update(dt: number): void {
    const cappedDt = Math.min(dt, 0.1);

    // Countdown state machine
    if (this.state.phase === 'countdown') {
      this.countdownTimer -= cappedDt;
      let stepLabel = '3';
      if (this.countdownTimer <= 0.15) {
        stepLabel = 'BEGIN!';
        this.state.phase = 'playing';
        this.beginBannerTimer = 0.9;
        this.physics.setWarmupWallsEnabled(false);
      } else if (this.countdownTimer <= 1.15) {
        stepLabel = '1';
      } else if (this.countdownTimer <= 2.15) {
        stepLabel = '2';
      }
      if (stepLabel !== this.lastCountdownStep) {
        this.lastCountdownStep = stepLabel;
        this.state.countdownLabel = stepLabel;
      }
    } else if (this.beginBannerTimer > 0) {
      this.beginBannerTimer -= cappedDt;
      if (this.beginBannerTimer <= 0) {
        this.state.countdownLabel = '';
      }
    }

    // Shrinking arena & random events during active match
    if (this.state.phase === 'playing') {
      this.state.matchTimeLeft = Math.max(0, this.state.matchTimeLeft - cappedDt);
      if (this.state.matchTimeLeft < 75) {
        const p = Math.min(1, (75 - this.state.matchTimeLeft) / 75);
        const target = 1.0 - p * 0.45;
        if (Math.abs(target - this.state.arenaScale) > 0.01) {
          this.state.arenaScale = target;
          this.physics.setArenaScale(target);
        }
      }

      // Power-up spawning
      this.powerupSpawnTimer -= cappedDt;
      if (this.powerupSpawnTimer <= 0 && this.state.powerups.size < 4) {
        const range = Math.max(6, (ARENA_CONFIG.size * this.state.arenaScale) / 2 - 6);
        const pu = new PowerUpSchema();
        pu.id = String(this.nextPowerupId++);
        pu.type = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
        pu.x = (Math.random() * 2 - 1) * range;
        pu.z = (Math.random() * 2 - 1) * range;
        this.state.powerups.set(pu.id, pu);
        this.powerupSpawnTimer = 6.5 + Math.random() * 3.0;
      }

      // Arena events
      if (this.activeEvent) {
        this.activeEventTimer -= cappedDt;
        if (this.activeEvent === 'wind_gusts') {
          this.vehicles.forEach((v, id) => {
            const p = this.state.players.get(id);
            if (!p?.alive) return;
            v.body.applyImpulse(
              {
                x: this.windDirX * 14 * cappedDt * v.config.mass,
                y: 0,
                z: this.windDirZ * 14 * cappedDt * v.config.mass,
              },
              true
            );
          });
        }
        if (this.activeEventTimer <= 0) this.clearArenaEvent();
      } else if (this.pendingEvent) {
        this.pendingEventWarnTimer -= cappedDt;
        const secs = Math.max(1, Math.ceil(this.pendingEventWarnTimer));
        const label = this.pendingEvent.replace('_', ' ').toUpperCase();
        this.state.eventBanner = `⚠️ ${label} IN ${secs}...`;
        if (this.pendingEventWarnTimer <= 0) {
          this.activeEvent = this.pendingEvent;
          this.pendingEvent = null;
          this.activeEventTimer = 8.0;
          this.state.eventBanner = `🔥 ${label} ACTIVE!`;
          if (this.activeEvent === 'slippery_floor') {
            this.vehicles.forEach((v) => (v.envSlipperyFloor = true));
          } else if (this.activeEvent === 'low_gravity') {
            this.physics.setGravity(ARENA_CONFIG.gravity * 0.48);
          } else if (this.activeEvent === 'wind_gusts') {
            const ang = Math.random() * Math.PI * 2;
            this.windDirX = Math.cos(ang);
            this.windDirZ = Math.sin(ang);
          }
        }
      } else {
        this.eventCooldown -= cappedDt;
        if (this.eventCooldown <= 0) {
          const pool: ArenaEventType[] = ['earthquake', 'slippery_floor', 'low_gravity', 'wind_gusts'];
          this.pendingEvent = pool[Math.floor(Math.random() * pool.length)];
          this.pendingEventWarnTimer = 3.0;
        }
      }
    }

    // Fixed 60 Hz physics simulation
    const fixedDt = ARENA_CONFIG.fixedTimestep;
    this.tickAccumulator += cappedDt;
    const allowDrive = this.state.phase === 'warmup' || this.state.phase === 'playing';

    while (this.tickAccumulator >= fixedDt) {
      this.vehicles.forEach((v, id) => {
        const p = this.state.players.get(id);
        if (!p?.alive) return;
        const inp = !allowDrive
          ? EMPTY_INPUT
          : p.isBot
            ? this.computeBotInput(id, v)
            : (this.playerInputs.get(id) ?? EMPTY_INPUT);
        if (p.isBot) this.playerInputs.set(id, inp);
        this.physics.stepVehicle(v, inp, fixedDt);
      });
      this.physics.step(this.handleCollision);
      this.tickAccumulator -= fixedDt;
    }

    // Sync state, check powerups & eliminations
    this.vehicles.forEach((v, id) => {
      const p = this.state.players.get(id);
      if (!p || !p.alive) return;
      this.syncVehicleToSchema(v, p);

      if (this.state.phase === 'playing') {
        const pos = v.body.translation();
        // Pickup check
        this.state.powerups.forEach((pu: PowerUpSchema, puId: string) => {
          if (pos.y > -2 && Math.hypot(pu.x - pos.x, pu.z - pos.z) < 2.6) {
            this.applyPowerUp(id, v, pu.type as PowerUpType);
            this.state.powerups.delete(puId);
          }
        });

        // Void check
        if (pos.y < ARENA_CONFIG.eliminationY) {
          this.eliminatePlayer(id, p, v);
        }
      }
    });
  }

  private applyPowerUp(playerId: string, v: ServerVehicleBody, type: PowerUpType): void {
    const def = POWERUP_DEFS[type];
    if (type === 'nitro_refill') v.nitroFuel = v.config.nitroMaxFuel;
    else if (type === 'shield') v.effects.shield = def.durationSec;
    else if (type === 'giant_bumper') v.effects.giant_bumper = def.durationSec;
    else if (type === 'heavyweight') v.effects.heavyweight = def.durationSec;
    else if (type === 'slippery_tyres') v.effects.slippery_tyres = def.durationSec;
    else if (type === 'shockwave') {
      const pos = v.body.translation();
      this.broadcast('shockwave', { x: pos.x, z: pos.z });
      this.vehicles.forEach((other, otherId) => {
        if (otherId === playerId || !this.state.players.get(otherId)?.alive) return;
        const op = other.body.translation();
        const dx = op.x - pos.x;
        const dz = op.z - pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.1 && dist < 14) {
          const strength = (1 - dist / 14) * 22 + 8;
          other.body.applyImpulse(
            {
              x: (dx / dist) * strength * other.config.mass,
              y: 3.0 * other.config.mass,
              z: (dz / dist) * strength * other.config.mass,
            },
            true
          );
          other.knockbackTimer = 0.35;
          other.lastHitById = playerId;
          other.lastHitTime = Date.now();
        }
      });
    }
    this.broadcast('powerupPicked', { playerId, type });
  }

  private eliminatePlayer(id: string, p: PlayerSchema, v: ServerVehicleBody): void {
    const allPlayers = Array.from(this.state.players.values()) as PlayerSchema[];
    const aliveBefore = allPlayers.filter((x) => x.alive).length;
    p.alive = false;
    p.rank = aliveBefore;

    const killerId =
      v.lastHitById && Date.now() - v.lastHitTime < 5000 ? v.lastHitById : null;
    const killer = killerId ? this.state.players.get(killerId) : null;
    if (killer) killer.kills += 1;

    this.broadcast('eliminated', {
      victimId: id,
      victimName: p.name,
      killerId: killer?.id ?? null,
      killerName: killer?.name ?? null,
    });

    const aliveNow = (Array.from(this.state.players.values()) as PlayerSchema[]).filter(
      (x) => x.alive
    );
    if (this.state.players.size >= 2 && aliveNow.length <= 1 && this.state.phase === 'playing') {
      this.state.phase = 'ended';
      this.clearArenaEvent();
      const winner = aliveNow[0];
      if (winner) winner.rank = 1;
      this.state.winnerName = winner ? `${winner.name} WINS!` : 'DRAW!';
    } else if (this.state.players.size === 1 && aliveNow.length === 0) {
      this.state.phase = 'ended';
      this.clearArenaEvent();
      this.state.winnerName = `${p.name} FELL!`;
    }
  }

  private syncVehicleToSchema(v: ServerVehicleBody, p: PlayerSchema): void {
    const pos = v.body.translation();
    const rot = v.body.rotation();
    const lv = v.body.linvel();
    const inp = this.playerInputs.get(p.id) ?? EMPTY_INPUT;

    p.x = pos.x;
    p.y = pos.y;
    p.z = pos.z;
    p.qx = rot.x;
    p.qy = rot.y;
    p.qz = rot.z;
    p.qw = rot.w;
    p.speed = Math.hypot(lv.x, lv.z);
    p.nitroFuel = v.nitroFuel;
    p.steer = inp.steer;
    p.isDrifting = v.isDrifting;
    p.isBraking = v.isBraking;
    p.isNitroActive = v.isNitroActive;
    p.hasShield = v.effects.shield > 0;
    p.auraColor =
      v.effects.giant_bumper > 0
        ? 0xff6b81
        : v.effects.heavyweight > 0
          ? 0xa4b0be
          : v.effects.slippery_tyres > 0
            ? 0x70a1ff
            : 0;
  }
}
