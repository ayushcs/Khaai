import { Schema, MapSchema, type } from '@colyseus/schema';

export class PlayerSchema extends Schema {
  @type('string') id = '';
  @type('string') name = 'Player';
  @type('string') classId = 'hatchback';
  @type('boolean') ready = false;
  @type('boolean') alive = true;
  @type('boolean') connected = true;
  @type('boolean') isBot = false;
  @type('boolean') isSpectator = false;
  @type('number') kills = 0;
  @type('number') rank = 1;

  @type('number') x = 0;
  @type('number') y = 1.5;
  @type('number') z = 0;
  @type('number') qx = 0;
  @type('number') qy = 0;
  @type('number') qz = 0;
  @type('number') qw = 1;

  @type('number') speed = 0;
  @type('number') nitroFuel = 100;
  @type('number') steer = 0;
  @type('boolean') isDrifting = false;
  @type('boolean') isBraking = false;
  @type('boolean') isNitroActive = false;
  @type('boolean') hasShield = false;
  @type('number') auraColor = 0;
}

export class PowerUpSchema extends Schema {
  @type('string') id = '';
  @type('string') type = 'nitro_refill';
  @type('number') x = 0;
  @type('number') z = 0;
}

export class KhaaiRoomState extends Schema {
  @type('string') roomCode = '';
  @type('string') hostId = '';
  @type('boolean') locked = false;
  @type('boolean') fillBots = false;
  @type('string') phase = 'warmup'; // 'warmup' | 'countdown' | 'playing' | 'ended'
  @type('string') countdownLabel = '';
  @type('number') matchTimeLeft = 120;
  @type('number') arenaScale = 1.0;
  @type('string') eventBanner = '';
  @type('string') winnerName = '';

  @type({ map: PlayerSchema }) players = new MapSchema<PlayerSchema>();
  @type({ map: PowerUpSchema }) powerups = new MapSchema<PowerUpSchema>();
}
