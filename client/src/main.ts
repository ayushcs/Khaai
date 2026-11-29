import './style.css';
import { Game } from './game/Game.js';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #game-canvas element');
  }

  const game = await Game.create(canvas);
  game.start();
}

bootstrap().catch((err) => {
  console.error('Failed to start KHAAI!:', err);
});
