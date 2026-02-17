import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  ControllerFlowIntent,
  ControllerFlowState,
  JoinPartyRef,
  Party,
  PartyMember,
  PlaybackRunState,
  PlaybackSession,
} from "../types";
import { HttpError, httpGet } from "../lib/http";

const CONTROLLER_FLOW_STORAGE_KEY = "watchjio.controller.flow.v1";

const INITIAL_STATE: ControllerFlowState = {
  intent: null,
  joinPartyRef: null,
  savedNickname: "",
  party: null,
  selfMember: null,
  memberToken: null,
  playbackSession: null,
  personalOffsetSec: 0,
  runState: "unspecified",
  positionMs: 0,
  lastAction: null,
};

interface ControllerFlowActions {
  setIntent(intent: ControllerFlowIntent, joinPartyRef?: JoinPartyRef | null): void;
  setPartyContext(input: { party: Party; selfMember: PartyMember; memberToken: string }): void;
  refreshPartyContext(input: { party: Party; selfMember: PartyMember; memberToken: string }): void;
  setParty(party: Party): void;
  setPlaybackSession(session: PlaybackSession): void;
  setPersonalOffsetSec(offsetSec: number): void;
  updateControllerState(input: {
    runState?: PlaybackRunState;
    positionMs?: number;
    personalOffsetSec?: number;
    lastAction?: string | null;
  }): void;
  leaveParty(savedNickname?: string): void;
}

interface GetPartyResponse {
  party: Party;
}

interface ControllerFlowContextValue {
  state: ControllerFlowState;
  actions: ControllerFlowActions;
}

const ControllerFlowContext = createContext<ControllerFlowContextValue | null>(null);

function normalizeParty(party: Party): Party {
  return {
    ...party,
    members: party.members.map((member) => ({
      ...member,
      hasLinkedSession: Boolean(member.hasLinkedSession),
    })),
  };
}

function loadStateFromStorage(): ControllerFlowState {
  if (typeof window === "undefined") {
    return INITIAL_STATE;
  }

  const raw = window.localStorage.getItem(CONTROLLER_FLOW_STORAGE_KEY);
  if (!raw) {
    return INITIAL_STATE;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ControllerFlowState>;
    const parsedParty = parsed.party
      ? {
          ...parsed.party,
          partyName: parsed.party.partyName ?? "",
        }
      : null;
    return {
      ...INITIAL_STATE,
      ...parsed,
      joinPartyRef: parsed.joinPartyRef ?? null,
      savedNickname:
        typeof parsed.savedNickname === "string"
          ? parsed.savedNickname
          : parsed.selfMember?.nickname ?? "",
      party: parsedParty ? normalizeParty(parsedParty as Party) : null,
      selfMember: parsed.selfMember ?? null,
      memberToken: parsed.memberToken ?? null,
      playbackSession: parsed.playbackSession ?? null,
      lastAction: parsed.lastAction ?? null,
      personalOffsetSec:
        typeof parsed.personalOffsetSec === "number" ? parsed.personalOffsetSec : 0,
      positionMs: typeof parsed.positionMs === "number" ? parsed.positionMs : 0,
      runState: parsed.runState ?? "unspecified",
    };
  } catch {
    return INITIAL_STATE;
  }
}

export function ControllerFlowProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<ControllerFlowState>(loadStateFromStorage);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    window.localStorage.setItem(CONTROLLER_FLOW_STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    const memberToken = state.memberToken?.trim();
    if (!memberToken) {
      return;
    }

    let cancelled = false;

    void httpGet<GetPartyResponse>("/api/v1/parties/me", {
      memberToken,
    })
      .then((response) => {
        if (cancelled) {
          return;
        }
        const normalizedParty = normalizeParty(response.party);

        setState((current) => {
          if (current.memberToken?.trim() !== memberToken) {
            return current;
          }

          let nextSelfMember = current.selfMember;
          if (current.selfMember) {
            const matched = normalizedParty.members.find(
              (member) => member.memberId === current.selfMember?.memberId,
            );
            if (matched) {
              nextSelfMember = matched;
            }
          }

          return {
            ...current,
            party: normalizedParty,
            selfMember: nextSelfMember,
            savedNickname: nextSelfMember?.nickname ?? current.savedNickname,
          };
        });
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }

        if (error instanceof HttpError && [401, 403, 404].includes(error.status)) {
          setState((current) => {
            if (current.memberToken?.trim() !== memberToken) {
              return current;
            }

            return {
              ...INITIAL_STATE,
              savedNickname: current.selfMember?.nickname ?? current.savedNickname,
            };
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [state.memberToken]);

  const actions = useMemo<ControllerFlowActions>(
    () => ({
      setIntent(intent, joinPartyRef = null) {
        setState((current) => ({
          ...current,
          intent,
          joinPartyRef: intent === "join" ? joinPartyRef : null,
        }));
      },
      setPartyContext(input) {
        const party = normalizeParty(input.party);
        setState((current) => ({
          ...current,
          savedNickname: input.selfMember.nickname,
          party,
          selfMember: input.selfMember,
          memberToken: input.memberToken,
          playbackSession: null,
          runState: "unspecified",
          positionMs: 0,
          lastAction: null,
          personalOffsetSec: 0,
        }));
      },
      refreshPartyContext(input) {
        const party = normalizeParty(input.party);
        setState((current) => ({
          ...current,
          savedNickname: input.selfMember.nickname,
          party,
          selfMember: input.selfMember,
          memberToken: input.memberToken,
        }));
      },
      setParty(party) {
        const normalizedParty = normalizeParty(party);
        setState((current) => {
          let nextSelfMember = current.selfMember;
          if (current.selfMember) {
            const matched = normalizedParty.members.find(
              (member) => member.memberId === current.selfMember?.memberId,
            );
            if (matched) {
              nextSelfMember = matched;
            }
          }

          return {
            ...current,
            party: normalizedParty,
            selfMember: nextSelfMember,
            savedNickname: nextSelfMember?.nickname ?? current.savedNickname,
          };
        });
      },
      setPlaybackSession(session) {
        setState((current) => ({
          ...current,
          playbackSession: session,
        }));
      },
      setPersonalOffsetSec(offsetSec) {
        setState((current) => ({
          ...current,
          personalOffsetSec: offsetSec,
        }));
      },
      updateControllerState(input) {
        setState((current) => ({
          ...current,
          runState: input.runState ?? current.runState,
          positionMs: input.positionMs ?? current.positionMs,
          personalOffsetSec: input.personalOffsetSec ?? current.personalOffsetSec,
          lastAction: input.lastAction ?? current.lastAction,
        }));
      },
      leaveParty(savedNickname = "") {
        setState({
          ...INITIAL_STATE,
          savedNickname: savedNickname.trim(),
        });
      },
    }),
    [],
  );

  const value = useMemo(
    () => ({
      state,
      actions,
    }),
    [actions, state],
  );

  return <ControllerFlowContext.Provider value={value}>{children}</ControllerFlowContext.Provider>;
}

export function useControllerFlow(): ControllerFlowContextValue {
  const context = useContext(ControllerFlowContext);
  if (!context) {
    throw new Error("useControllerFlow must be used inside ControllerFlowProvider");
  }
  return context;
}
