import { useEffect, useMemo, useRef, useState } from "react";
import {
  applyAction,
  chartSeedCode,
  createDefeatScenario,
  createFinalSinkScenario,
  createGame,
  createLateGameScenario,
  createSinkSelectionScenario,
  getPlayerView,
  outcomeReason,
  outcomeTitle,
  playAiTurnFrames,
  sinkBannerText,
  type Coord,
  type GameState,
  type PlayerId,
  type PlayerView,
  type PublicShip,
} from "../game";
import { FLEET_ROSTER, PLAYER_NAMES, SHIP_STATS } from "../game/constants";
import { Board } from "./Board";
import { Hud } from "./Hud";
import { flagSpriteSrc } from "./ShipSprite";
import { formatGridLabel } from "../game/geometry";
import {
  canFireNow,
  canRotateFromView,
  fireableFromView,
  fleetHasFireTarget,
  defaultPivotFromView,
  reachableFromView,
  rotationFromView,
  sailPreviewFromView,
} from "./viewRules";
import { hullIndexAt, shipOccupies } from "../game/hull";
import type { TurnDirection } from "../game/types";
import {
  cueTurnReady,
  loadTurnPingEnabled,
  nextTurnCue,
  saveTurnPingEnabled,
  unlockTurnAudio,
  type TurnCueMemory,
} from "./turnCue";
import {
  nodeServerMetaPresent,
  resolveOnlineEndpoint,
  wakeRemoteServer,
} from "./onlineEndpoint";

type Screen = "lobby" | "hotseat" | "ai" | "online";
type ActionMode = "move" | "fire" | "idle";

const ONLINE_NOTICE =
  "Online rooms need a live game server. Solo vs AI and Hot-Seat are ready to play right here.";
const SEAT_KEY = "ghost-bearing-seat";
const HEARTBEAT_MS = 20_000;
const PONG_WAIT_MS = 8_000;

interface OnlineState {
  code: string | null;
  you: PlayerId | null;
  waiting: boolean;
  view: PlayerView | null;
  error: string | null;
  revision: number;
  reconnecting: boolean;
  waking: boolean;
  rematchYou: boolean;
  rematchOpponent: boolean;
  opponentConnected: boolean;
}

interface SeatMemory {
  code: string;
  token: string;
  you: PlayerId;
}

function currentOnlineEndpoint() {
  return resolveOnlineEndpoint(window.location, nodeServerMetaPresent());
}

function roomFromUrl(): string {
  return new URLSearchParams(window.location.search).get("room")?.toUpperCase() ?? "";
}

function seedFromUrl(): number | undefined {
  const raw = new URLSearchParams(window.location.search).get("seed");
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const seed = Number(raw);
  return Number.isSafeInteger(seed) && seed > 0 ? seed : undefined;
}

function isRoomCode(code: string): boolean {
  return /^[A-Z0-9]{6}$/.test(code);
}

function inviteUrl(code: string): string {
  return `${window.location.origin}${window.location.pathname}?room=${code}`;
}

function loadSeat(): SeatMemory | null {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const raw = store.getItem(SEAT_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as SeatMemory;
      if (isRoomCode(parsed.code) && parsed.token && (parsed.you === 0 || parsed.you === 1)) return parsed;
    } catch {
      /* ignore broken storage */
    }
  }
  return null;
}

function saveSeat(seat: SeatMemory) {
  const raw = JSON.stringify(seat);
  sessionStorage.setItem(SEAT_KEY, raw);
  localStorage.setItem(SEAT_KEY, raw);
}

function clearSeat() {
  sessionStorage.removeItem(SEAT_KEY);
  localStorage.removeItem(SEAT_KEY);
}

function InviteActions({
  code,
  copied,
  onShare,
  onCopy,
  showCode = true,
}: {
  code: string;
  copied: boolean;
  onShare: () => void;
  onCopy: () => void;
  showCode?: boolean;
}) {
  return (
    <div className="invite">
      {showCode && <code data-testid="room-code">{code}</code>}
      <p className="invite-url" data-testid="invite-url">
        {inviteUrl(code)}
      </p>
      <div className="invite-actions">
        <button type="button" data-testid="share-invite" onClick={onShare}>
          Share Invite Link
        </button>
        <button type="button" data-testid="copy-link" onClick={onCopy}>
          {copied ? "Copied!" : "Copy Invite Link"}
        </button>
      </div>
    </div>
  );
}

export function App() {
  const [screen, setScreen] = useState<Screen>("lobby");
  const [joinCode, setJoinCode] = useState(roomFromUrl());
  const [game, setGame] = useState<GameState | null>(null);
  const [seat, setSeat] = useState<PlayerId>(0);
  const [handoff, setHandoff] = useState<PlayerId | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<ActionMode>("move");
  const [flash, setFlash] = useState("");
  const [onlineNotice, setOnlineNotice] = useState("");
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  const [online, setOnline] = useState<OnlineState>({
    code: roomFromUrl() || null,
    you: null,
    waiting: false,
    view: null,
    error: null,
    revision: 0,
    reconnecting: false,
    waking: false,
    rematchYou: false,
    rematchOpponent: false,
    opponentConnected: true,
  });
  const [commitPending, setCommitPending] = useState(false);
  const [aim, setAim] = useState<Coord | null>(null);
  const [pivotIndex, setPivotIndex] = useState(1);
  const [hoverTile, setHoverTile] = useState<Coord | null>(null);
  const [pingOn, setPingOn] = useState(() => loadTurnPingEnabled());
  const cueMemory = useRef<TurnCueMemory | null>(null);
  const [sinkBanner, setSinkBanner] = useState<string | null>(null);
  const [showOutcome, setShowOutcome] = useState(false);
  const bannerSeen = useRef("");
  const bannerTimer = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const aiTimer = useRef<number | null>(null);
  const remoteRetry = useRef(0);
  const pendingOnlineScenario = useRef<string | null>(null);
  const lastOnlineSeed = useRef<number | null>(null);
  const onlineReady = useRef(false);
  const socketGen = useRef(0);
  const copiedTimer = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteMenuOpen, setInviteMenuOpen] = useState(false);
  const gameRef = useRef<GameState | null>(null);
  const seatRef = useRef<PlayerId>(0);
  const handoffRef = useRef<PlayerId | null>(null);
  const screenRef = useRef<Screen>("lobby");
  const tokenRef = useRef<string | null>(null);
  const codeRef = useRef<string | null>(null);
  const youRef = useRef<PlayerId | null>(null);
  const revisionRef = useRef(0);
  const intentionalClose = useRef(false);
  const reconnectTimer = useRef<number | null>(null);
  const pingTimer = useRef<number | null>(null);
  const pongTimer = useRef<number | null>(null);
  const pendingCommit = useRef<
    | { type: "fire"; shipId: string; target: Coord }
    | { type: "holdFire" }
    | null
  >(null);
  const lastTurnKey = useRef("");
  const handoffTimer = useRef<number | null>(null);
  const aimRef = useRef<Coord | null>(null);
  const selectedIdRef = useRef<string | null>(null);

  gameRef.current = game;
  seatRef.current = seat;
  handoffRef.current = handoff;
  screenRef.current = screen;
  aimRef.current = aim;
  selectedIdRef.current = selectedId;

  const localView = useMemo(() => {
    if (!game) return null;
    return getPlayerView(game, seat);
  }, [game, seat]);

  const view = screen === "online" ? online.view : localView;
  const selected = view?.ships.find((s) => s.id === selectedId) ?? null;

  const highlights = useMemo(() => {
    if (!view || !selected || selected.owner !== view.you) return [];
    if (view.activePlayer !== view.you || view.winner !== null) return [];
    if (mode === "move" && !view.actionsUsed.moved) return reachableFromView(view, selected);
    if (mode === "fire" && canFireNow(view)) return fireableFromView(view, selected);
    return [];
  }, [view, selected, mode]);

  const turnPreviews = useMemo(() => {
    if (!view || !selected || selected.owner !== view.you || selected.length < 2) return [];
    if (view.activePlayer !== view.you || view.winner !== null) return [];
    if (mode !== "move" || view.actionsUsed.moved) return [];
    return (["left", "right"] as const).flatMap((direction) => {
      const choice = rotationFromView(view, selected, direction, pivotIndex);
      return choice ? [{ ...choice, direction }] : [];
    });
  }, [view, selected, mode, pivotIndex]);

  const movePreview = useMemo(() => {
    if (!view || !selected || !hoverTile || mode !== "move" || view.actionsUsed.moved) return null;
    if (view.activePlayer !== view.you || view.winner !== null) return null;
    return sailPreviewFromView(view, selected, hoverTile);
  }, [view, selected, hoverTile, mode]);

  useEffect(() => {
    const scenario = new URLSearchParams(window.location.search).get("scenario");
    if (scenario === "online-final-sink") {
      pendingOnlineScenario.current = "final-sink";
      return;
    }
    if (
      scenario === "late-game" ||
      scenario === "sink-selection" ||
      scenario === "hotseat-win" ||
      scenario === "final-sink" ||
      scenario === "defeat"
    ) {
      const next =
        scenario === "late-game"
          ? createLateGameScenario()
          : scenario === "sink-selection"
            ? createSinkSelectionScenario()
            : scenario === "defeat"
              ? createDefeatScenario()
              : createFinalSinkScenario();
      gameRef.current = next;
      setGame(next);
      setSeat(scenario === "defeat" || scenario === "final-sink" ? 0 : next.activePlayer);
      setHandoff(null);
      setScreen(scenario === "defeat" || scenario === "final-sink" ? "ai" : "hotseat");
      setFlash("");
      setCommitPending(false);
      setSinkBanner(null);
      setShowOutcome(false);
      bannerSeen.current = "";
      resetSelection();
      return;
    }
    const code = roomFromUrl();
    if (!code) return;
    setJoinCode(code);
    if (!isRoomCode(code)) return;
    const stored = loadSeat();
    if (stored && stored.code === code) connectOnline("rejoin", code, stored.token);
    else connectOnline("join", code);
    return () => {
      intentionalClose.current = true;
      stopHeartbeat();
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!view || view.winner !== null || view.activePlayer !== view.you) return;
    const mine = view.ships.filter((ship) => ship.owner === view.you);
    if (selectedId && mine.some((ship) => ship.id === selectedId)) return;
    const next =
      mine.find((ship) => ship.length > 1 && (!view.actionsUsed.moved || canFireNow(view))) ??
      mine.find(() => !view.actionsUsed.moved || canFireNow(view)) ??
      mine[0] ??
      null;
    setSelectedId(next?.id ?? null);
    setAim(null);
    if (!next) return;
    setMode(!view.actionsUsed.moved ? "move" : canFireNow(view) ? "fire" : "move");
  }, [view, selectedId]);

  useEffect(() => {
    if (screen !== "ai" || !game || game.winner !== null) return;
    if (game.activePlayer !== 1) return;
    let cancelled = false;
    const timers: number[] = [];
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        timers.push(window.setTimeout(resolve, ms));
      });
    void (async () => {
      await wait(700);
      if (cancelled) return;
      const start = gameRef.current;
      if (!start || start.activePlayer !== 1 || start.winner !== null) return;
      const frames = playAiTurnFrames(start);
      for (let index = 0; index < frames.length; index++) {
        if (cancelled) return;
        const frame = frames[index]!;
        const previous = index === 0 ? start : frames[index - 1]!;
        gameRef.current = frame;
        setGame(frame);
        setSelectedId(null);
        setMode("move");
        const shot = frame.lastShots[0];
        const fired = frame.actionsUsed.fired && !previous.actionsUsed.fired;
        const delay = fired ? (shot?.result === "sink" ? 1500 : 1000) : 520;
        await wait(delay);
      }
    })();
    return () => {
      cancelled = true;
      for (const timer of timers) window.clearTimeout(timer);
      if (aiTimer.current) window.clearTimeout(aiTimer.current);
    };
  }, [screen, game?.activePlayer, game?.turn, game?.winner]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      syncOrReconnect();
    };
    const onFocus = () => syncOrReconnect();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onFocus);
      socketGen.current += 1;
      intentionalClose.current = true;
      stopHeartbeat();
      if (handoffTimer.current) window.clearTimeout(handoffTimer.current);
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!onlineNotice) return;
    noticeRef.current?.scrollIntoView({ block: "nearest", behavior: "auto" });
  }, [onlineNotice]);

  useEffect(() => {
    const unlock = () => unlockTurnAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  useEffect(() => {
    if (!view || (screen !== "ai" && screen !== "online")) {
      cueMemory.current = null;
      return;
    }
    const myTurn = view.activePlayer === view.you && view.winner === null;
    const next = nextTurnCue(cueMemory.current, {
      mode: screen,
      myTurn,
      turn: view.turn,
      you: view.you,
      activePlayer: view.activePlayer,
      winner: view.winner,
    });
    cueMemory.current = next.memory;
    if (next.fire) cueTurnReady(pingOn);
  }, [view, screen, pingOn]);

  useEffect(() => {
    if (handoff !== null) {
      if (bannerTimer.current) window.clearTimeout(bannerTimer.current);
      setSinkBanner(null);
      return;
    }
    if (!view) return;
    const shot = view.lastShots[0];
    const text = sinkBannerText(view.you, shot);
    if (!text || !shot?.sunkShip) return;
    const key = `${shot.turn}:${shot.sunkShip.id}:${view.you}`;
    if (bannerSeen.current === key) return;
    bannerSeen.current = key;
    setSinkBanner(text);
    if (bannerTimer.current) window.clearTimeout(bannerTimer.current);
    const hold = view.winner !== null ? 1100 : 2200;
    bannerTimer.current = window.setTimeout(() => setSinkBanner(null), hold);
  }, [view, handoff]);

  useEffect(() => {
    if (!view || view.winner === null) {
      setShowOutcome(false);
      return;
    }
    const delay = view.lastShots[0]?.result === "sink" ? 1100 : 160;
    const timer = window.setTimeout(() => {
      setSinkBanner(null);
      setShowOutcome(true);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [view?.winner, view?.winReason, view?.lastShots[0]?.result, view?.turn]);

  function resetSelection() {
    setSelectedId(null);
    setMode("move");
    setAim(null);
  }

  function clearAim() {
    setAim(null);
  }

  function startLocal(kind: "hotseat" | "ai", fresh = false) {
    const seed = fresh ? undefined : seedFromUrl();
    const next = seed ? createGame({ seed }) : createGame();
    gameRef.current = next;
    setGame(next);
    setSeat(0);
    setHandoff(null);
    setScreen(kind);
    setFlash("");
    setCommitPending(false);
    setSinkBanner(null);
    setShowOutcome(false);
    setHoverTile(null);
    setPivotIndex(1);
    bannerSeen.current = "";
    cueMemory.current = null;
    if (handoffTimer.current) window.clearTimeout(handoffTimer.current);
    if (bannerTimer.current) window.clearTimeout(bannerTimer.current);
    resetSelection();
  }

  function stopHeartbeat() {
    if (pingTimer.current) window.clearInterval(pingTimer.current);
    if (pongTimer.current) window.clearTimeout(pongTimer.current);
    pingTimer.current = null;
    pongTimer.current = null;
  }

  function startHeartbeat(ws: WebSocket) {
    stopHeartbeat();
    pingTimer.current = window.setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: "ping" }));
      if (pongTimer.current) window.clearTimeout(pongTimer.current);
      pongTimer.current = window.setTimeout(() => {
        if (wsRef.current === ws) ws.close();
      }, PONG_WAIT_MS);
    }, HEARTBEAT_MS);
  }

  function rememberSeat(code: string, token: string, you: PlayerId) {
    tokenRef.current = token;
    codeRef.current = code;
    youRef.current = you;
    saveSeat({ code, token, you });
  }

  function applyOnlineState(msg: {
    code?: string;
    you?: PlayerId;
    token?: string | null;
    revision?: number;
    waiting?: boolean;
    opponentConnected?: boolean;
    rematchYou?: boolean;
    rematchOpponent?: boolean;
    view?: PlayerView | null;
  }) {
    const revision = Number(msg.revision ?? 0);
    if (revision && revision < revisionRef.current) return;
    if (revision) revisionRef.current = revision;
    if (msg.view) onlineReady.current = true;
    if (msg.code && msg.token && (msg.you === 0 || msg.you === 1)) {
      rememberSeat(msg.code, msg.token, msg.you);
    }
    if (msg.view && lastOnlineSeed.current !== null && msg.view.seed !== lastOnlineSeed.current) {
      bannerSeen.current = "";
      setSinkBanner(null);
      setShowOutcome(false);
      setHoverTile(null);
      setPivotIndex(1);
      cueMemory.current = null;
      lastTurnKey.current = "";
      resetSelection();
    }
    if (msg.view) lastOnlineSeed.current = msg.view.seed;
    const turnKey = msg.view ? `${msg.view.turn}:${msg.view.activePlayer}:${msg.you ?? ""}` : "";
    if (turnKey && turnKey !== lastTurnKey.current) {
      lastTurnKey.current = turnKey;
      resetSelection();
    }
    if (msg.view && (msg.view.activePlayer !== msg.you || msg.view.winner !== null)) {
      pendingCommit.current = null;
      setCommitPending(false);
      setAim(null);
    }
    setOnline((prev) => ({
      ...prev,
      code: msg.code ?? prev.code,
      you: msg.you ?? prev.you,
      waiting: Boolean(msg.waiting),
      view: msg.view ?? prev.view,
      error: null,
      revision: revision || prev.revision,
      reconnecting: false,
      waking: false,
      rematchYou: Boolean(msg.rematchYou),
      rematchOpponent: Boolean(msg.rematchOpponent),
      opponentConnected: msg.opponentConnected ?? prev.opponentConnected,
    }));
    if (pendingCommit.current && msg.view && msg.view.activePlayer === msg.you && msg.view.winner === null) {
      const payload = pendingCommit.current;
      pendingCommit.current = null;
      wsRef.current?.send(JSON.stringify(payload));
    }
  }

  function scheduleReconnect() {
    if (intentionalClose.current || screenRef.current !== "online") return;
    if (!codeRef.current || !tokenRef.current) return;
    if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
    setOnline((prev) => ({ ...prev, reconnecting: true, error: null }));
    reconnectTimer.current = window.setTimeout(() => {
      if (!codeRef.current || !tokenRef.current) return;
      connectOnline("rejoin", codeRef.current, tokenRef.current);
    }, 400);
  }

  function syncOrReconnect() {
    if (screenRef.current !== "online") return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "sync" }));
      return;
    }
    scheduleReconnect();
  }

  function connectOnline(intent: "create" | "join" | "rejoin", code?: string, token?: string) {
    void openOnlineSocket(intent, code, token);
  }

  async function openOnlineSocket(intent: "create" | "join" | "rejoin", code?: string, token?: string) {
    setOnlineNotice("");
    const endpoint = currentOnlineEndpoint();
    if (!endpoint.available) {
      setScreen("lobby");
      setOnlineNotice(ONLINE_NOTICE);
      return;
    }
    intentionalClose.current = false;
    const previous = wsRef.current;
    const gen = ++socketGen.current;
    if (intent !== "rejoin") {
      onlineReady.current = false;
      revisionRef.current = 0;
      lastTurnKey.current = "";
      lastOnlineSeed.current = null;
      pendingCommit.current = null;
      setCommitPending(false);
      setAim(null);
      remoteRetry.current = 0;
    }
    stopHeartbeat();
    setScreen("online");
    if (intent !== "rejoin") {
      setOnline({
        code: code ?? null,
        you: null,
        waiting: true,
        view: null,
        error: null,
        revision: 0,
        reconnecting: false,
        waking: endpoint.remote,
        rematchYou: false,
        rematchOpponent: false,
        opponentConnected: true,
      });
      setFlash("");
      resetSelection();
    } else {
      setOnline((prev) => ({ ...prev, reconnecting: true, waking: endpoint.remote, error: null }));
    }

    if (endpoint.remote) {
      void wakeRemoteServer(endpoint.healthUrl, 6, 900);
    }
    if (gen !== socketGen.current) return;

    const ws = new WebSocket(endpoint.wsUrl);
    wsRef.current = ws;
    if (previous && previous !== ws) previous.close();

    ws.addEventListener("open", () => {
      if (gen !== socketGen.current) return;
      startHeartbeat(ws);
      if (intent === "create") {
        ws.send(
          JSON.stringify({
            type: "create",
            ...(pendingOnlineScenario.current ? { scenario: pendingOnlineScenario.current } : {}),
          }),
        );
      } else if (intent === "rejoin") ws.send(JSON.stringify({ type: "rejoin", code, token }));
      else ws.send(JSON.stringify({ type: "join", code }));
    });
    ws.addEventListener("message", (event) => {
      if (gen !== socketGen.current) return;
      const msg = JSON.parse(String(event.data)) as {
        type: string;
        code?: string;
        you?: PlayerId;
        token?: string | null;
        revision?: number;
        waiting?: boolean;
        view?: PlayerView | null;
        error?: string;
        opponentConnected?: boolean;
        rematchYou?: boolean;
        rematchOpponent?: boolean;
      };
      if (msg.type === "pong") {
        if (pongTimer.current) window.clearTimeout(pongTimer.current);
        pongTimer.current = null;
        return;
      }
      if (msg.type === "created" || msg.type === "joined" || msg.type === "rejoined") {
        onlineReady.current = true;
        const nextCode = msg.code ?? null;
        if (nextCode && msg.token && (msg.you === 0 || msg.you === 1)) {
          rememberSeat(nextCode, msg.token, msg.you);
        }
        setOnline((prev) => ({
          ...prev,
          code: nextCode,
          you: msg.you ?? prev.you,
          error: null,
          reconnecting: false,
          waking: false,
          revision: msg.revision ?? prev.revision,
        }));
        if (nextCode) {
          const url = new URL(window.location.href);
          url.searchParams.set("room", nextCode);
          window.history.replaceState({}, "", url);
        }
      }
      if (msg.type === "state") applyOnlineState(msg);
      if (msg.type === "error") {
        pendingCommit.current = null;
        setCommitPending(false);
        setOnline((prev) => ({ ...prev, error: msg.error ?? "Request failed.", reconnecting: false }));
        setFlash(msg.error ?? "Request failed.");
      }
    });
    ws.addEventListener("close", () => {
      if (gen !== socketGen.current || wsRef.current !== ws) return;
      stopHeartbeat();
      if (intentionalClose.current) return;
      if (!onlineReady.current && intent !== "rejoin") {
        if (endpoint.remote && remoteRetry.current < 5) {
          remoteRetry.current += 1;
          setOnline((prev) => ({ ...prev, waking: true, error: null }));
          window.setTimeout(() => {
            if (socketGen.current === gen) void openOnlineSocket(intent, code, token);
          }, 1400);
          return;
        }
        setScreen("lobby");
        setOnlineNotice(
          endpoint.remote
            ? "The online server is still waking up. Wait a few seconds, then Create or Join again."
            : "Could not reach the online room. Try Create or Join again.",
        );
        return;
      }
      scheduleReconnect();
    });
  }

  function sendOnline(payload: unknown) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      scheduleReconnect();
      return false;
    }
    ws.send(JSON.stringify(payload));
    return true;
  }

  function applyLocal(action: Parameters<typeof applyAction>[1]) {
    const current = gameRef.current;
    if (!current) return;
    const commitsTurn = action.type === "fire" || action.type === "holdFire" || action.type === "endTurn";
    if (commitsTurn && handoffRef.current !== null) return;
    if (commitsTurn && current.activePlayer !== seatRef.current) return;
    const result = applyAction(current, action);
    if (!result.ok) {
      setFlash(result.error);
      setCommitPending(false);
      return;
    }
    setFlash("");
    gameRef.current = result.state;
    setAim(null);
    if (commitsTurn && screenRef.current === "hotseat" && result.state.winner === null) {
      setGame(result.state);
      setCommitPending(true);
      if (handoffTimer.current) window.clearTimeout(handoffTimer.current);
      const delay =
        action.type === "fire" ? (result.state.lastShots[0]?.result === "sink" ? 1500 : 900) : 0;
      handoffTimer.current = window.setTimeout(() => {
        setHandoff(result.state.activePlayer);
        setSeat(result.state.activePlayer);
        setCommitPending(false);
        resetSelection();
      }, delay);
      return;
    }
    setGame(result.state);
    setCommitPending(false);
    if (result.state.activePlayer !== seatRef.current) resetSelection();
  }

  function onShip(ship: PublicShip) {
    if (!view || ship.owner !== view.you) return;
    if (selectedIdRef.current !== ship.id) clearAim();
    setSelectedId(ship.id);
    setPivotIndex(defaultPivotFromView(view, ship));
    if (!view.actionsUsed.moved) setMode("move");
    else if (canFireNow(view)) setMode("fire");
  }

  function onTile(coord: Coord) {
    if (!view || !selected) return;
    if (mode === "fire") {
      const legal = fireableFromView(view, selected).some((tile) => tile.x === coord.x && tile.y === coord.y);
      if (!legal || !canFireNow(view)) return;
      const currentAim = aimRef.current;
      if (currentAim && currentAim.x === coord.x && currentAim.y === coord.y) {
        clearAim();
        return;
      }
      setAim(coord);
      return;
    }
    if (mode !== "move") return;
    if (selected.length > 1 && shipOccupies(selected, coord)) {
      const index = hullIndexAt(selected, coord);
      if (index >= 0) setPivotIndex(index);
      return;
    }
    clearAim();
    if (screen === "online") {
      sendOnline({ type: "move", shipId: selected.id, to: coord });
      return;
    }
    applyLocal({ type: "move", shipId: selected.id, to: coord });
  }

  function onTurn(direction: TurnDirection) {
    if (!selected) return;
    clearAim();
    if (screen === "online") {
      sendOnline({ type: "rotate", shipId: selected.id, direction, pivotIndex });
      return;
    }
    applyLocal({ type: "rotate", shipId: selected.id, direction, pivotIndex });
  }

  function onUndo() {
    clearAim();
    if (screen === "online") {
      sendOnline({ type: "undo" });
      return;
    }
    applyLocal({ type: "undo" });
  }

  function commitTurn(payload: { type: "fire"; shipId: string; target: Coord } | { type: "holdFire" }) {
    if (commitPending) return;
    if (!view || view.activePlayer !== view.you || view.winner !== null) return;
    setCommitPending(true);
    if (screen === "online") {
      pendingCommit.current = payload;
      if (!sendOnline(payload)) return;
      return;
    }
    applyLocal(payload);
  }

  function onShoot() {
    const target = aimRef.current;
    const shipId = selectedIdRef.current;
    if (!target || !shipId || !view?.ships.some((ship) => ship.id === shipId && ship.owner === view.you)) return;
    commitTurn({ type: "fire", shipId, target });
  }

  function onHoldFire() {
    commitTurn({ type: "holdFire" });
  }

  function leaveToLobby() {
    intentionalClose.current = true;
    socketGen.current += 1;
    stopHeartbeat();
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "leave" }));
    }
    wsRef.current?.close();
    clearSeat();
    tokenRef.current = null;
    codeRef.current = null;
    setScreen("lobby");
    setGame(null);
    setInviteMenuOpen(false);
    setCommitPending(false);
    setAim(null);
    setSinkBanner(null);
    setShowOutcome(false);
    bannerSeen.current = "";
    cueMemory.current = null;
    lastOnlineSeed.current = null;
    pendingOnlineScenario.current = null;
    window.history.replaceState({}, "", window.location.pathname);
  }

  function rematch() {
    if (screen === "hotseat" || screen === "ai") {
      startLocal(screen, true);
      return;
    }
    sendOnline({ type: "rematch" });
  }

  function markCopied() {
    setCopied(true);
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), 1800);
  }

  async function copyRoomLink() {
    if (!online.code) return;
    await navigator.clipboard.writeText(inviteUrl(online.code));
    markCopied();
  }

  async function shareRoomLink() {
    if (!online.code) return;
    const url = inviteUrl(online.code);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Ghost Bearing",
          text: `Join my Ghost Bearing room ${online.code}`,
          url,
        });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await copyRoomLink();
  }

  if (screen === "lobby") {
    return (
      <main className="shell lobby" data-testid="lobby">
        <header className="hero">
          <p className="eyebrow">Two-player naval chart</p>
          <h1>Ghost Bearing</h1>
          <p className="lede">
            Capture the flag with a living fleet. Every salvo leaves a smoke trail the enemy can read
            for one turn.
          </p>
        </header>
        <section className="mode-grid">
          <button type="button" className="mode-card" data-testid="mode-hotseat" onClick={() => startLocal("hotseat")}>
            <strong>Hot-Seat</strong>
            <span>Pass-and-play with a privacy handoff between turns.</span>
          </button>
          <button type="button" className="mode-card" data-testid="mode-ai" onClick={() => startLocal("ai")}>
            <strong>Solo vs Tactical AI</strong>
            <span>Take the Azure Fleet against a fog-fair opponent.</span>
          </button>
          <button
            type="button"
            className="mode-card"
            data-testid="mode-create"
            onClick={() => connectOnline("create")}
          >
            <strong>Create Online Room</strong>
            <span>Get a 6-character code, then share or copy the invite link.</span>
          </button>
          <form
            className="mode-card join-card"
            onSubmit={(e) => {
              e.preventDefault();
              connectOnline("join", joinCode.trim().toUpperCase());
            }}
          >
            <strong>Join Online Room</strong>
            <input
              data-testid="join-code"
              value={joinCode}
              maxLength={6}
              placeholder="ABC123"
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            />
            <button type="submit" data-testid="join-room">
              Join
            </button>
          </form>
        </section>
        {onlineNotice && (
          <p ref={noticeRef} className="online-notice" data-testid="online-notice" role="status">
            {onlineNotice}
          </p>
        )}
        <section className="rules-panel" data-testid="rules-panel">
          <h2>Fleet rules</h2>
          <p>
            Each side sails {FLEET_ROSTER.map((ship) => ship.name).join(", ")}. Scout HP is below Cruiser HP, and
            Cruiser HP is below Battleship HP. Battleship shots deal {SHIP_STATS.battleship.damage} damage; Scout and
            Cruiser shots deal 1.
          </p>
          <table>
            <thead>
              <tr>
                <th>Ship</th>
                <th>HP</th>
                <th>Move</th>
                <th>Vis</th>
                <th>Fire</th>
                <th>Dmg</th>
              </tr>
            </thead>
            <tbody>
              {(["scout", "cruiser", "battleship"] as const).map((shipClass) => (
                <tr key={shipClass}>
                  <td>{shipClass === "scout" ? "Scout" : shipClass === "cruiser" ? "Cruiser" : "Battleship"}</td>
                  <td>{SHIP_STATS[shipClass].hp}</td>
                  <td>{SHIP_STATS[shipClass].move}</td>
                  <td>{SHIP_STATS[shipClass].vision}</td>
                  <td>{SHIP_STATS[shipClass].fireRange}</td>
                  <td>{SHIP_STATS[shipClass].damage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    );
  }

  if (screen === "online" && (online.waiting || !online.view)) {
    return (
      <main className="shell lobby waiting-room" data-testid="waiting-room">
        <p className="eyebrow">Ghost Bearing · Online room</p>
        <h1 className="room-code-hero" data-testid={online.code ? "room-code" : undefined}>
          {online.code ?? (online.waking ? "Waking server…" : "Connecting…")}
        </h1>
        <p className="lede">Share this code or link. The chart opens when the second captain arrives.</p>
        <p className="waiting-pulse" data-testid="waiting-status" role="status">
          {online.waking
            ? "Waking the online server…"
            : online.code
              ? "Waiting for the other captain…"
              : "Connecting to the room…"}
        </p>
        {online.code && (
          <InviteActions
            code={online.code}
            copied={copied}
            showCode={false}
            onShare={() => void shareRoomLink()}
            onCopy={() => void copyRoomLink()}
          />
        )}
        {online.error && <p className="error">{online.error}</p>}
        {online.reconnecting && <p className="status">Reconnecting to the room…</p>}
        <button type="button" className="ghost" data-testid="waiting-back" onClick={leaveToLobby}>
          Back
        </button>
      </main>
    );
  }

  if (!view) return null;

  if (handoff !== null && screen === "hotseat") {
    return (
      <main className="shell handoff" data-testid="handoff">
        <p className="eyebrow">Ghost Bearing · Privacy handoff</p>
        <h1>Pass the chart to {PLAYER_NAMES[handoff]}</h1>
        <p className="lede">The previous fleet’s fog of war is hidden. Continue only when the next captain is ready.</p>
        <button
          type="button"
          data-testid="handoff-continue"
          onClick={() => {
            setHandoff(null);
            setFlash("");
          }}
        >
          I am {PLAYER_NAMES[handoff]}
        </button>
      </main>
    );
  }

  const canAct = view.activePlayer === view.you && view.winner === null && (screen !== "ai" || view.you === 0);
  const status =
    flash ||
    (online.reconnecting
      ? "Reconnecting — restoring the latest chart…"
      : screen === "online" && !online.opponentConnected
        ? "Opponent disconnected — waiting for them to reconnect…"
        : screen === "ai" && view.activePlayer === 1 && view.winner === null
          ? "Crimson fleet is maneuvering…"
          : view.winner !== null
        ? `${PLAYER_NAMES[view.winner]} wins by ${view.winReason === "flag" ? "flag capture" : "fleet elimination"}.`
        : canAct && aim && selected
          ? `${selected.name} aiming at ${formatGridLabel(aim)} — press Shoot.`
          : canAct && !fleetHasFireTarget(view)
            ? "No shot in range — Hold Fire to pass."
            : canAct && mode === "fire" && !aim
              ? "Tap a red tile to aim."
              : canAct && view.actionsUsed.moved
                ? "Moved — tap Fire to aim, Undo, or Hold Fire."
                : canAct && selected
                  ? selected.length > 1
                    ? `${selected.name} selected — sail a gold tile or turn 90°.`
                    : `${selected.name} selected — tap a gold tile to move.`
                  : view.smokeTrails.some((t) => t.shooter !== view.you)
                    ? "Enemy smoke is on the chart — read the firing line."
                    : canAct && !aim
                      ? "Tap a red tile to aim."
                      : "Stand by.");

  return (
    <main className="shell play" data-testid="play-screen" data-revision={screen === "online" ? online.revision : undefined}>
      {screen === "online" && !online.opponentConnected && !online.waiting && (
        <p className="disconnect-banner" data-testid="opponent-disconnect" role="status">
          Opponent disconnected — waiting for them to reconnect…
        </p>
      )}
      <header className="topbar">
        <div>
          <p className="eyebrow">Ghost Bearing</p>
          <strong>{screen === "hotseat" ? "Hot-Seat" : screen === "ai" ? "Solo vs AI" : `Room ${online.code}`}</strong>
          <p className="chart-tag" data-testid="chart-tag">
            {view.chartName} · {chartSeedCode(view.seed)}
          </p>
        </div>
        <div className="topbar-actions">
          {screen === "online" && online.waiting && online.code && (
            <div className="invite-menu">
              <button
                type="button"
                className="ghost"
                data-testid="invite-menu"
                onClick={() => setInviteMenuOpen((open) => !open)}
              >
                Invite
              </button>
              {inviteMenuOpen && (
                <div className="invite-menu-panel" data-testid="invite-menu-panel">
                  <InviteActions
                    code={online.code}
                    copied={copied}
                    onShare={() => void shareRoomLink()}
                    onCopy={() => void copyRoomLink()}
                  />
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            className="ghost"
            data-testid="turn-ping-toggle"
            aria-pressed={pingOn}
            onClick={() => {
              const next = !pingOn;
              setPingOn(next);
              saveTurnPingEnabled(next);
              if (next) unlockTurnAudio();
            }}
          >
            {pingOn ? "Ping On" : "Ping Off"}
          </button>
          <button type="button" className="ghost" data-testid="leave-game" onClick={leaveToLobby}>
            Leave
          </button>
        </div>
      </header>
      <div className="play-grid">
        <Board
          view={view}
          selectedId={selectedId}
          aim={aim}
          mode={mode}
          highlights={highlights}
          turnPreviews={turnPreviews}
          pivotIndex={pivotIndex}
          movePreview={movePreview}
          onTile={onTile}
          onShip={onShip}
          onHoverTile={setHoverTile}
        />
        <Hud
          view={view}
          selected={selected}
          mode={mode}
          status={status}
          aim={aim}
          hasFireTarget={fleetHasFireTarget(view)}
          canAct={canAct}
          commitPending={commitPending}
          onSelect={onShip}
          onMode={setMode}
          onShoot={onShoot}
          onHoldFire={onHoldFire}
          onUndo={onUndo}
          onTurn={onTurn}
          canTurnLeft={Boolean(selected && canRotateFromView(view, selected, "left", pivotIndex))}
          canTurnRight={Boolean(selected && canRotateFromView(view, selected, "right", pivotIndex))}
          pivotIndex={pivotIndex}
          onPivot={setPivotIndex}
        />
      </div>
      {sinkBanner && !showOutcome && (
        <button
          type="button"
          className="sink-banner"
          data-testid="sink-banner"
          onClick={() => setSinkBanner(null)}
        >
          {sinkBanner}
        </button>
      )}
      {showOutcome && view.winner !== null && (
        <OutcomeOverlay
          winner={view.winner}
          you={view.you}
          reason={view.winReason}
          mode={screen === "hotseat" ? "hotseat" : screen === "ai" ? "ai" : "online"}
          rematchYou={online.rematchYou}
          rematchOpponent={online.rematchOpponent}
          onRematch={rematch}
          onLobby={leaveToLobby}
        />
      )}
    </main>
  );
}

function OutcomeOverlay({
  winner,
  you,
  reason,
  mode,
  rematchYou = false,
  rematchOpponent = false,
  onRematch,
  onLobby,
}: {
  winner: PlayerId;
  you: PlayerId;
  reason: PlayerView["winReason"];
  mode: "hotseat" | "ai" | "online";
  rematchYou?: boolean;
  rematchOpponent?: boolean;
  onRematch: () => void;
  onLobby: () => void;
}) {
  const outcome = outcomeTitle(winner, you, mode);
  const detail = outcomeReason(winner, you, reason, mode);
  return (
    <div
      className={`outcome-overlay ${outcome.kind}`}
      data-testid={outcome.kind === "win" ? "victory" : "defeat"}
      role="dialog"
      aria-modal="true"
      aria-label={outcome.title}
    >
      {outcome.kind === "win" ? (
        <div className="win-fx" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} className={`spark spark-${i}`} />
          ))}
          <span className="flare flare-a" />
          <span className="flare flare-b" />
        </div>
      ) : (
        <div className="lose-fx" aria-hidden="true">
          <span className="lose-vignette" />
          <span className="lose-smoke smoke-a" />
          <span className="lose-smoke smoke-b" />
          <span className="lose-wave wave-a" />
          <span className="lose-wave wave-b" />
        </div>
      )}
      <div className="outcome-card">
        <div className={`outcome-crest ${outcome.kind}`} aria-hidden="true">
          <img src={flagSpriteSrc(winner)} alt="" />
          {outcome.kind === "lose" && <span className="crest-sink" />}
        </div>
        <h2>{outcome.title}</h2>
        <p data-testid="outcome-reason">{detail}</p>
        {mode === "online" && rematchOpponent && !rematchYou && (
          <p className="rematch-status" data-testid="rematch-status">
            Opponent wants a rematch!
          </p>
        )}
        {mode === "online" && rematchYou && (
          <p className="rematch-status" data-testid="rematch-status">
            Waiting for opponent to accept rematch…
          </p>
        )}
        <div className="outcome-actions">
          <button
            type="button"
            data-testid="outcome-rematch"
            onClick={onRematch}
            disabled={mode === "online" && rematchYou}
          >
            {mode === "online" && rematchYou ? "Rematch requested" : "Rematch"}
          </button>
          <button type="button" className="ghost" data-testid="outcome-lobby" onClick={onLobby}>
            Back to Lobby
          </button>
        </div>
      </div>
    </div>
  );
}
