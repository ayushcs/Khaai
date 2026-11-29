export interface LobbyDirectoryEntry {
  roomCode: string;
  roomId: string;
  hostName: string;
  players: number;
  maxPlayers: number;
}

/**
 * Lightweight Firebase Anonymous Auth + Cloud Firestore REST client for the
 * live lobby directory. Activates automatically when VITE_FIREBASE_API_KEY
 * and VITE_FIREBASE_PROJECT_ID are configured; otherwise Colyseus handles
 * direct room-code matchmaking.
 */
export class FirebaseService {
  private readonly apiKey = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;
  private readonly projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;
  private idToken: string | null = null;
  private uid: string | null = null;
  public readonly enabled: boolean;

  constructor() {
    this.enabled = Boolean(this.apiKey && this.projectId);
  }

  async ensureSignedIn(): Promise<string | null> {
    if (!this.enabled || !this.apiKey) return null;
    if (this.uid && this.idToken) return this.uid;

    try {
      const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${this.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ returnSecureToken: true }),
        }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { localId?: string; idToken?: string };
      this.uid = data.localId ?? null;
      this.idToken = data.idToken ?? null;
      return this.uid;
    } catch {
      return null;
    }
  }

  async publishLobby(entry: LobbyDirectoryEntry): Promise<void> {
    if (!this.enabled || !this.projectId) return;
    await this.ensureSignedIn();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.idToken) headers.Authorization = `Bearer ${this.idToken}`;

    await fetch(
      `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/lobbies/${encodeURIComponent(entry.roomCode)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          fields: {
            roomCode: { stringValue: entry.roomCode },
            roomId: { stringValue: entry.roomId },
            hostName: { stringValue: entry.hostName },
            players: { integerValue: String(entry.players) },
            maxPlayers: { integerValue: String(entry.maxPlayers) },
          },
        }),
      }
    ).catch(() => {});
  }

  async removeLobby(roomCode: string): Promise<void> {
    if (!this.enabled || !this.projectId || !roomCode) return;
    const headers: Record<string, string> = {};
    if (this.idToken) headers.Authorization = `Bearer ${this.idToken}`;
    await fetch(
      `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/lobbies/${encodeURIComponent(roomCode)}`,
      { method: 'DELETE', headers }
    ).catch(() => {});
  }

  async fetchLobbies(): Promise<LobbyDirectoryEntry[]> {
    if (!this.enabled || !this.projectId) return [];
    try {
      const headers: Record<string, string> = {};
      if (this.idToken) headers.Authorization = `Bearer ${this.idToken}`;
      const res = await fetch(
        `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/lobbies`,
        { headers }
      );
      if (!res.ok) return [];
      const data = (await res.json()) as {
        documents?: Array<{
          fields?: Record<string, { stringValue?: string; integerValue?: string }>;
        }>;
      };
      return (data.documents ?? []).map((d) => ({
        roomCode: d.fields?.roomCode?.stringValue ?? '',
        roomId: d.fields?.roomId?.stringValue ?? '',
        hostName: d.fields?.hostName?.stringValue ?? 'Host',
        players: Number(d.fields?.players?.integerValue ?? 1),
        maxPlayers: Number(d.fields?.maxPlayers?.integerValue ?? 8),
      }));
    } catch {
      return [];
    }
  }
}
