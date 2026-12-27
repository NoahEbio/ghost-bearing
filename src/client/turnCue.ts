export interface TurnCueMemory {
  armed: boolean;
  key: string;
}

export interface TurnCueInput {
  mode: "hotseat" | "ai" | "online" | "lobby";
  myTurn: boolean;
  turn: number;
  you: number;
  activePlayer: number;
  winner: number | null;
}

export function turnCueKey(input: Pick<TurnCueInput, "turn" | "you" | "activePlayer" | "winner">): string {
  return `${input.turn}:${input.you}:${input.activePlayer}:${input.winner ?? "none"}`;
}

/** Fire only when play returns to you after the opponent or AI acted. */
export function nextTurnCue(
  prev: TurnCueMemory | null,
  input: TurnCueInput,
): { memory: TurnCueMemory; fire: boolean } {
  const key = turnCueKey(input);
  const eligible = (input.mode === "ai" || input.mode === "online") && input.winner === null;
  if (!prev) {
    return { memory: { armed: eligible && !input.myTurn, key }, fire: false };
  }
  if (prev.key === key) {
    return { memory: prev, fire: false };
  }
  const fire = eligible && prev.armed && input.myTurn;
  return {
    memory: { armed: eligible && !input.myTurn, key },
    fire,
  };
}

export function vibrateTurnReady(): void {
  try {
    navigator.vibrate?.([120, 60, 120]);
  } catch {
    /* Vibration API is optional. */
  }
}

const MUTE_KEY = "ghost-bearing-turn-ping";

export function loadTurnPingEnabled(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveTurnPingEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, enabled ? "on" : "off");
  } catch {
    /* ignore storage failures */
  }
}

let audioCtx: AudioContext | null = null;

export function unlockTurnAudio(): void {
  try {
    const Ctor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audioCtx ??= new Ctor();
    if (audioCtx.state === "suspended") void audioCtx.resume();
  } catch {
    /* Audio is optional. */
  }
}

export function playTurnPing(): void {
  try {
    unlockTurnAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.08);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  } catch {
    /* Audio is optional. */
  }
}

export function cueTurnReady(soundOn: boolean): void {
  vibrateTurnReady();
  if (soundOn) playTurnPing();
}
