import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useControllerFlow } from "../context/ControllerFlowContext";
import {
  CONTROL_STATE_POLL_INTERVAL_MS,
  PLAYBACK_POSITION_TICK_INTERVAL_MS,
} from "../lib/clientConfig";
import { httpGet, httpPost, openEventStream } from "../lib/http";
import { VlcRemoteControlSocket } from "../lib/vlcRemote";
import type {
  ControllerCommand,
  ControllerDownlinkEnvelope,
  DownlinkPlaybackCommand,
  PlaybackRunState,
} from "../types";

const ICON_BACK = "https://api.iconify.design/material-symbols/arrow-back.svg";
const ICON_REWIND_5 =
  "https://api.iconify.design/material-symbols/keyboard-double-arrow-left.svg";
const ICON_REWIND_1 = "https://api.iconify.design/material-symbols/chevron-left.svg";
const ICON_PLAY = "https://api.iconify.design/material-symbols/play-circle.svg";
const ICON_PAUSE = "https://api.iconify.design/material-symbols/pause-circle.svg";
const ICON_FORWARD_1 = "https://api.iconify.design/material-symbols/chevron-right.svg";
const ICON_FORWARD_5 =
  "https://api.iconify.design/material-symbols/keyboard-double-arrow-right.svg";
const ICON_MINUS = "https://api.iconify.design/material-symbols/remove.svg";
const ICON_PLUS = "https://api.iconify.design/material-symbols/add.svg";

interface SectionItem {
  title: string;
  content: string | string[];
}

interface ControlPlaybackResponse {
  runState: PlaybackRunState;
  consensusPositionMs: number;
}

const BASE_SEEK_BUTTONS: Array<{
  icon: string;
  label: string;
  command: ControllerCommand;
}> = [
  {
    icon: ICON_REWIND_5,
    label: "-5s",
    command: { kind: "seekBy", deltaMs: -5000 },
  },
  {
    icon: ICON_REWIND_1,
    label: "-1s",
    command: { kind: "seekBy", deltaMs: -1000 },
  },
  {
    icon: ICON_FORWARD_1,
    label: "+1s",
    command: { kind: "seekBy", deltaMs: 1000 },
  },
  {
    icon: ICON_FORWARD_5,
    label: "+5s",
    command: { kind: "seekBy", deltaMs: 5000 },
  },
];

function formatClock(ms: number): string {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function ControlPanelPage() {
  const navigate = useNavigate();
  const { state, actions } = useControllerFlow();
  const stateRef = useRef(state);
  const vlcSocketRef = useRef<VlcRemoteControlSocket | null>(null);
  const vlcSocketUrlRef = useRef<string>("");

  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [displayPositionMs, setDisplayPositionMs] = useState(() => state.positionMs);
  const [isOffsetInputEditing, setIsOffsetInputEditing] = useState(false);
  const [offsetInputMs, setOffsetInputMs] = useState(() =>
    String(Math.round(state.personalOffsetSec * 1000)),
  );
  const [vlcConnected, setVlcConnected] = useState(false);

  const interpolationIntervalRef = useRef<number | null>(null);
  const lastSsePlaybackUpdateAtRef = useRef(0);
  const currentOffsetMs = Math.round(state.personalOffsetSec * 1000);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    return () => {
      vlcSocketRef.current?.close();
      vlcSocketRef.current = null;
    };
  }, []);

  const clearInterpolationTimer = useCallback(() => {
    if (interpolationIntervalRef.current !== null) {
      window.clearInterval(interpolationIntervalRef.current);
      interpolationIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    setDisplayPositionMs(state.positionMs);
    clearInterpolationTimer();

    if (state.runState !== "playing") {
      return;
    }

    const basePositionMs = state.positionMs;
    const startedAtMs = Date.now();
    interpolationIntervalRef.current = window.setInterval(() => {
      const elapsedMs = Date.now() - startedAtMs;
      setDisplayPositionMs(Math.max(0, basePositionMs + elapsedMs));
    }, PLAYBACK_POSITION_TICK_INTERVAL_MS);

    return () => {
      clearInterpolationTimer();
    };
  }, [clearInterpolationTimer, state.positionMs, state.runState]);

  useEffect(() => {
    if (!isOffsetInputEditing) {
      setOffsetInputMs(String(currentOffsetMs));
    }
  }, [currentOffsetMs, isOffsetInputEditing]);

  const partyMemberList = useMemo(() => {
    if (!state.party?.members.length) {
      return ["No party members"];
    }
    return state.party.members.map((member) => {
      const suffix = member.memberId === state.selfMember?.memberId ? " (you)" : "";
      return `${member.nickname}${suffix}`;
    });
  }, [state.party?.members, state.selfMember?.memberId]);

  const playPauseButton = useMemo(
    () =>
      state.runState === "playing"
        ? {
            icon: ICON_PAUSE,
            label: "Pause",
            command: { kind: "pause" } as ControllerCommand,
          }
        : {
            icon: ICON_PLAY,
            label: "Start",
            command: { kind: "start" } as ControllerCommand,
          },
    [state.runState],
  );

  const seekButtons = useMemo(
    () => [...BASE_SEEK_BUTTONS.slice(0, 2), playPauseButton, ...BASE_SEEK_BUTTONS.slice(2)],
    [playPauseButton],
  );

  const vlcStatus = useMemo(() => {
    if (vlcConnected) {
      return "Connected";
    }
    if (state.vlcRemoteControlUrl.trim()) {
      return "Disconnected";
    }
    return "Not connected";
  }, [state.vlcRemoteControlUrl, vlcConnected]);

  const sectionItems: SectionItem[] = [
    {
      title: "Party Members",
      content: partyMemberList,
    },
    {
      title: "Party Runtime",
      content: [`State: ${state.runState}`, `Position: ${formatClock(displayPositionMs)}`],
    },
    {
      title: "VLC Bridge",
      content: [`Status: ${vlcStatus}`, `Remote URL: ${state.vlcRemoteControlUrl || "-"}`],
    },
  ];

  const sendCommands = async (commands: ControllerCommand[], actionLabel: string) => {
    if (!state.memberToken || !state.playerLinked) {
      setError("Setup page is incomplete. Create/join party and link a player first.");
      return;
    }

    setError(null);
    setIsSending(true);

    try {
      let latest: ControlPlaybackResponse = {
        runState: state.runState,
        consensusPositionMs: state.positionMs,
      };

      for (const command of commands) {
        if (command.kind === "start") {
          latest = await httpPost<ControlPlaybackResponse>(
            "/api/v1/parties/me/start",
            undefined,
            { memberToken: state.memberToken },
          );
          continue;
        }

        if (command.kind === "pause") {
          latest = await httpPost<ControlPlaybackResponse>(
            "/api/v1/parties/me/pause",
            undefined,
            { memberToken: state.memberToken },
          );
          continue;
        }

        latest = await httpPost<ControlPlaybackResponse>(
          "/api/v1/parties/me/seek",
          { deltaMs: Math.trunc(command.deltaMs) },
          { memberToken: state.memberToken },
        );
      }

      actions.updateControllerState({
        runState: latest.runState,
        positionMs: latest.consensusPositionMs,
        lastAction: actionLabel,
      });
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "Failed to send command.");
    } finally {
      setIsSending(false);
    }
  };

  const updateOffsetMsLocally = (nextOffsetMs: number) => {
    actions.setPersonalOffsetSec(nextOffsetMs / 1000);
    actions.updateControllerState({
      lastAction: `Offset ${nextOffsetMs > 0 ? "+" : ""}${nextOffsetMs}ms`,
    });
  };

  const adjustOffset = (deltaMs: number) => {
    const nextOffsetMs = Math.round(state.personalOffsetSec * 1000 + deltaMs);
    updateOffsetMsLocally(nextOffsetMs);
  };

  const submitOffsetInput = () => {
    const trimmed = offsetInputMs.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      setError("Offset must be an integer in milliseconds.");
      setOffsetInputMs(String(currentOffsetMs));
      return;
    }

    const nextOffsetMs = Number.parseInt(trimmed, 10);
    if (Number.isNaN(nextOffsetMs)) {
      setError("Offset must be an integer in milliseconds.");
      setOffsetInputMs(String(currentOffsetMs));
      return;
    }

    if (nextOffsetMs === currentOffsetMs) {
      setOffsetInputMs(String(currentOffsetMs));
      return;
    }

    updateOffsetMsLocally(nextOffsetMs);
  };

  const onCopyPartyName = async () => {
    if (!state.party?.partyName) {
      return;
    }

    try {
      await navigator.clipboard.writeText(state.party.partyName);
      setSnackbarMessage("Party name copied to clipboard.");
    } catch {
      setError("Failed to copy party name.");
    }
  };

  const getVlcSocket = useCallback(() => {
    const url = stateRef.current.vlcRemoteControlUrl.trim();
    if (!url) {
      throw new Error("Set VLC remote URL on Setup first.");
    }

    if (!vlcSocketRef.current || vlcSocketUrlRef.current !== url) {
      vlcSocketRef.current?.close();
      vlcSocketRef.current = new VlcRemoteControlSocket(url);
      vlcSocketUrlRef.current = url;
      setVlcConnected(false);
    }

    return vlcSocketRef.current;
  }, []);

  const forwardPlaybackCommandsToVlc = useCallback(
    async (commands: DownlinkPlaybackCommand[], personalOffsetMs: number) => {
      if (!commands.length) {
        return;
      }
      if (!vlcConnected) {
        return;
      }

      const socket = getVlcSocket();

      for (const command of commands) {
        switch (command.kind) {
          case "started":
            await socket.send({ message: "play" });
            break;
          case "stopped":
            await socket.send({ message: "pause" });
            break;
          case "seekToConsensus": {
            const targetPositionMs = Math.max(
              0,
              Math.trunc(command.consensusPositionMs + personalOffsetMs),
            );
            await socket.send({
              message: "set-progress",
              id: targetPositionMs,
            });
            break;
          }
        }
      }
    },
    [getVlcSocket, vlcConnected],
  );

  const applyControllerDownlink = useCallback(
    (envelope: ControllerDownlinkEnvelope) => {
      const current = stateRef.current;
      if (current.party && envelope.partyId !== current.party.partyId) {
        return;
      }

      let nextRunState = current.runState;
      let nextPositionMs = current.positionMs;
      let nextParty = current.party;

      for (const update of envelope.partyUpdates) {
        if (update.kind === "newParticipantJoined" || update.kind === "memberNicknameUpdated") {
          nextParty = update.party;
        }
      }

      for (const command of envelope.playbackCommands) {
        switch (command.kind) {
          case "started":
            nextRunState = "playing";
            break;
          case "stopped":
            nextRunState = "paused";
            break;
          case "seekToConsensus":
            nextPositionMs = Math.max(0, Math.trunc(command.consensusPositionMs));
            break;
        }
      }

      if (nextParty) {
        actions.setParty(nextParty);
      }

      if (envelope.playbackCommands.length > 0) {
        lastSsePlaybackUpdateAtRef.current = Date.now();
        clearInterpolationTimer();
        actions.updateControllerState({
          runState: nextRunState,
          positionMs: nextPositionMs,
        });

        void forwardPlaybackCommandsToVlc(
          envelope.playbackCommands,
          Math.round(current.personalOffsetSec * 1000),
        ).catch((forwardError) => {
          setVlcConnected(false);
          setError(
            forwardError instanceof Error
              ? `Failed to forward to VLC: ${forwardError.message}`
              : "Failed to forward to VLC.",
          );
        });
      }

      stateRef.current = {
        ...current,
        party: nextParty,
        runState: nextRunState,
        positionMs: nextPositionMs,
      };
    },
    [actions, clearInterpolationTimer, forwardPlaybackCommandsToVlc],
  );

  useEffect(() => {
    if (!state.memberToken || !state.playerLinked) {
      return;
    }

    if (state.runState !== "playing") {
      return;
    }

    let cancelled = false;
    let inFlight = false;

    const pollPlaybackState = async () => {
      if (cancelled || inFlight) {
        return;
      }

      const current = stateRef.current;
      const memberToken = current.memberToken?.trim();
      if (!memberToken) {
        return;
      }

      inFlight = true;
      const pollStartedAt = Date.now();
      try {
        const snapshot = await httpGet<ControlPlaybackResponse>("/api/v1/parties/me/state", {
          memberToken,
        });

        if (cancelled) {
          return;
        }

        if (lastSsePlaybackUpdateAtRef.current > pollStartedAt) {
          return;
        }

        actions.updateControllerState({
          runState: snapshot.runState,
          positionMs: snapshot.consensusPositionMs,
        });
      } catch (pollError) {
        if (cancelled) {
          return;
        }
        setError(pollError instanceof Error ? pollError.message : "Failed to poll playback state.");
      } finally {
        inFlight = false;
      }
    };

    void pollPlaybackState();
    const intervalId = window.setInterval(() => {
      void pollPlaybackState();
    }, CONTROL_STATE_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [actions, state.memberToken, state.playerLinked, state.runState]);

  useEffect(() => {
    const memberToken = state.memberToken?.trim();
    if (!memberToken || !state.playerLinked) {
      return;
    }

    const subscription = openEventStream<ControllerDownlinkEnvelope>(
      `/api/v1/parties/me/controller/events?memberToken=${encodeURIComponent(memberToken)}`,
      {
        onMessage: applyControllerDownlink,
        onError: (streamError) => {
          setError((current) => current ?? streamError.message);
        },
      },
    );

    return () => {
      subscription.close();
    };
  }, [applyControllerDownlink, state.memberToken, state.playerLinked]);

  useEffect(() => {
    if (!snackbarMessage) {
      return;
    }

    const timer = window.setTimeout(() => {
      setSnackbarMessage(null);
    }, 2000);

    return () => {
      window.clearTimeout(timer);
    };
  }, [snackbarMessage]);

  useEffect(() => {
    if (!state.playerLinked) {
      setVlcConnected(false);
      return;
    }

    if (!state.vlcRemoteControlUrl.trim()) {
      setVlcConnected(false);
      return;
    }

    let cancelled = false;

    const connectBridge = async () => {
      try {
        const socket = getVlcSocket();
        await socket.send({ message: "hello" });
        if (cancelled) {
          return;
        }
        setVlcConnected(true);
      } catch (connectError) {
        if (cancelled) {
          return;
        }
        setVlcConnected(false);
        setError((current) => {
          if (current) {
            return current;
          }
          if (connectError instanceof Error) {
            return `VLC bridge disconnected: ${connectError.message}`;
          }
          return "VLC bridge disconnected.";
        });
      }
    };

    void connectBridge();

    return () => {
      cancelled = true;
    };
  }, [getVlcSocket, state.playerLinked, state.vlcRemoteControlUrl]);

  if (!state.party || !state.memberToken || !state.playerLinked) {
    return (
      <main className="figma-page">
        <header className="figma-header">
          <button className="icon-button ghost" type="button" onClick={() => navigate("/setup")}>
            <img src={ICON_BACK} alt="" />
          </button>
        </header>
        <section className="figma-hero">
          <div className="setup-card">
            <p className="error-text">Setup is incomplete. Please create/join party and link a player first.</p>
            <button className="wide-button primary" type="button" onClick={() => navigate("/setup")}>
              Back to Setup
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="figma-page">
      <header className="figma-header control-header">
        <button className="icon-button ghost" type="button" onClick={() => navigate("/setup")} aria-label="Back to setup">
          <img src={ICON_BACK} alt="" />
        </button>
        <button
          className="control-header-title control-header-title-button"
          type="button"
          onClick={() => {
            void onCopyPartyName();
          }}
          aria-label="Copy party name"
        >
          {state.party.partyName}
        </button>
        <span className="control-header-spacer" aria-hidden />
      </header>

      <section className="control-body">
        <div className="status-block">
          <p className="body-base">{state.runState === "playing" ? "Playing" : "Paused"}</p>
          <p className="time-value">{formatClock(displayPositionMs)}</p>
        </div>

        <div className="nav-list">
          {seekButtons.map((item) => (
            <button
              key={item.label}
              className="nav-button"
              type="button"
              disabled={isSending}
              onClick={() => {
                void sendCommands([item.command], item.label);
              }}
            >
              <img src={item.icon} alt="" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="offset-field">
          <p className="body-base center">Personal Offset (ms)</p>
          <div className="offset-input-shell">
            <button
              className="icon-button subtle"
              type="button"
              onClick={() => {
                adjustOffset(-100);
              }}
              disabled={isSending}
              aria-label="Decrease offset"
            >
              <img src={ICON_MINUS} alt="" />
            </button>
            <input
              className="offset-number-input"
              type="text"
              inputMode="numeric"
              value={offsetInputMs}
              onFocus={() => setIsOffsetInputEditing(true)}
              onBlur={() => {
                setIsOffsetInputEditing(false);
                submitOffsetInput();
              }}
              onChange={(event) => {
                const nextValue = event.target.value;
                if (!/^-?\d*$/.test(nextValue)) {
                  return;
                }
                setOffsetInputMs(nextValue);
                setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setOffsetInputMs(String(currentOffsetMs));
                  setError(null);
                  setIsOffsetInputEditing(false);
                  event.currentTarget.blur();
                }
              }}
              disabled={isSending}
              aria-label="Personal offset in milliseconds"
            />
            <button
              className="icon-button subtle"
              type="button"
              onClick={() => {
                adjustOffset(100);
              }}
              disabled={isSending}
              aria-label="Increase offset"
            >
              <img src={ICON_PLUS} alt="" />
            </button>
          </div>
        </div>

        <div className="field-stack">
          <p className="body-secondary">VLC bridge status: {vlcStatus}</p>
        </div>

        <div className="section-list">
          {sectionItems.map((item) => (
            <section className="control-section" key={item.title}>
              <header className="control-section-titlebar">
                <h2 className="control-section-title">{item.title}</h2>
              </header>
              <div className="control-section-content">
                {Array.isArray(item.content) ? (
                  item.content.map((line) => <p key={line}>{line}</p>)
                ) : (
                  <p>{item.content}</p>
                )}
              </div>
            </section>
          ))}
        </div>

        {error ? <p className="error-text">{error}</p> : null}
        {snackbarMessage ? <p className="snackbar">{snackbarMessage}</p> : null}
      </section>
    </main>
  );
}

