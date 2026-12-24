"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { Difficulty, GameAction, GameState, LoadedDeck, ScenarioId } from "@/engine/types";
import { createInitialCampaignState } from "@/engine/campaign";
import { gameReducer } from "@/engine/reducer";
import { recoverStuckSavedState } from "@/engine/encounter";
import { CampaignSetup } from "@/components/CampaignSetup";
import { GameTabletop } from "@/components/GameTabletop";

const STORAGE_KEY = "ark_coyfish_save_v1";

function subscribeStorage(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}

function getStorageSnapshot(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export default function HomePage() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [undoStack, setUndoStack] = useState<GameState[]>([]);
  const [saveVersion, setSaveVersion] = useState(0);

  const rawSaved = useSyncExternalStore(
    subscribeStorage,
    getStorageSnapshot,
    () => null
  );

  // Re-evaluate savedState whenever storage snapshot or local save version changes
  const savedState: GameState | null = (() => {
    void saveVersion;
    if (!rawSaved) return null;
    try {
      const parsed = JSON.parse(rawSaved) as GameState;
      if (parsed && parsed.investigators?.length === 2 && parsed.scenario?.id) {
        return parsed;
      }
    } catch {
      return null;
    }
    return null;
  })();

  const persist = useCallback((next: GameState | null) => {
    try {
      if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      else localStorage.removeItem(STORAGE_KEY);
      setSaveVersion((v) => v + 1);
    } catch {
      // ignore quota errors
    }
  }, []);

  const handleStart = useCallback(
    (params: {
      deck1: LoadedDeck;
      deck2: LoadedDeck;
      difficulty: Difficulty;
      leadInvestigatorId: "inv1" | "inv2";
      startScenarioId: ScenarioId;
      mode: "campaign" | "standalone";
    }) => {
      const initial = createInitialCampaignState(params);
      setGameState(initial);
      setUndoStack([]);
      persist(initial);
    },
    [persist]
  );

  const handleDispatch = useCallback(
    (action: GameAction) => {
      setGameState((prev) => {
        if (!prev) return prev;
        const next = gameReducer(prev, action);
        if (next === prev) return prev;
        setUndoStack((u) => [...u.slice(-39), prev]);
        persist(next);
        return next;
      });
    },
    [persist]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prevStack) => {
      if (prevStack.length === 0) return prevStack;
      const previous = prevStack[prevStack.length - 1];
      setGameState(previous);
      persist(previous);
      return prevStack.slice(0, -1);
    });
  }, [persist]);

  const handleResume = useCallback(() => {
    if (savedState) {
      const recovered = recoverStuckSavedState(savedState);
      setGameState(recovered);
      setUndoStack([]);
      persist(recovered);
    }
  }, [savedState, persist]);

  const handleDiscardSave = useCallback(() => {
    persist(null);
  }, [persist]);

  const handleReset = useCallback(() => {
    setGameState(null);
  }, []);

  if (!gameState) {
    return (
      <CampaignSetup
        onStart={handleStart}
        hasSavedGame={Boolean(savedState)}
        savedSummary={
          savedState
            ? `${savedState.scenario.name} • Round ${savedState.round} • ${savedState.investigators.map((i) => i.name).join(" & ")}`
            : undefined
        }
        onResume={handleResume}
        onDiscardSave={handleDiscardSave}
      />
    );
  }

  return (
    <GameTabletop
      state={gameState}
      canUndo={undoStack.length > 0}
      dispatch={handleDispatch}
      onUndo={handleUndo}
      onReset={handleReset}
    />
  );
}
