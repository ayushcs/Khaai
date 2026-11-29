import { Client, type Room } from '@colyseus/sdk';
import type { InputState, VehicleClassId } from '@khaai/shared';
import { FirebaseService } from './FirebaseService.js';

export interface AvailableRoomInfo {
  roomId: string;
  roomCode: string;
  players: number;
  maxClients: number;
  phase: string;
  locked?: boolean;
}

export class MultiplayerClient {
  private readonly client: Client;
  private readonly httpBaseUrl: string;
  public readonly firebase = new FirebaseService();
  public room: Room | null = null;

  constructor() {
    const isHttps = window.location.protocol === 'https:';
    const host = window.location.hostname;
    const defaultWs = `${isHttps ? 'wss' : 'ws'}://${host}:2567`;
    const serverUrl = (import.meta.env.VITE_SERVER_URL as string | undefined) || defaultWs;
    this.httpBaseUrl = serverUrl.replace(/^ws(s?):\/\//, 'http$1://');
    this.client = new Client(serverUrl);
  }

  async createRoom(playerName: string, classId: VehicleClassId): Promise<Room> {
    await this.firebase.ensureSignedIn();
    const roomCode = Math.random().toString(36).substring(2, 8).toUpperCase();
    const room = await this.client.create('khaai', {
      name: playerName,
      classId,
      roomCode,
    });
    this.room = room;
    await this.firebase.publishLobby({
      roomCode,
      roomId: room.roomId,
      hostName: playerName,
      players: 1,
      maxPlayers: 8,
    });
    return room;
  }

  async joinByCode(
    roomCode: string,
    playerName: string,
    classId: VehicleClassId,
    password?: string
  ): Promise<Room> {
    await this.firebase.ensureSignedIn();
    const code = roomCode.trim().toUpperCase();
    const rooms = await this.listRooms();
    const target = rooms.find((r) => r.roomCode === code);
    if (!target) {
      throw new Error(`Room "${code}" not found`);
    }
    const room = await this.client.joinById(target.roomId, {
      name: playerName,
      classId,
      password,
    });
    this.room = room;
    return room;
  }

  async joinById(
    roomId: string,
    playerName: string,
    classId: VehicleClassId,
    password?: string
  ): Promise<Room> {
    await this.firebase.ensureSignedIn();
    const room = await this.client.joinById(roomId, {
      name: playerName,
      classId,
      password,
    });
    this.room = room;
    return room;
  }

  async listRooms(): Promise<AvailableRoomInfo[]> {
    const res = await fetch(`${this.httpBaseUrl}/api/rooms`);
    if (!res.ok) return [];
    return (await res.json()) as AvailableRoomInfo[];
  }

  sendInput(input: InputState): void {
    this.room?.send('input', input);
  }

  sendSelectCar(classId: VehicleClassId): void {
    this.room?.send('selectCar', { classId });
  }

  sendReady(ready?: boolean): void {
    this.room?.send('ready', { ready });
  }

  sendRematch(): void {
    this.room?.send('rematch');
  }

  sendToggleLock(password: string): void {
    this.room?.send('toggleLock', { password });
  }

  sendToggleFillBots(): void {
    this.room?.send('toggleFillBots');
  }

  sendKick(targetId: string): void {
    this.room?.send('kick', { targetId });
  }

  async leave(): Promise<void> {
    if (this.room) {
      await this.room.leave(true).catch(() => {});
      this.room = null;
    }
  }
}
