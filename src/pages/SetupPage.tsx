import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useControllerFlow } from "../context/ControllerFlowContext";
import { httpPost } from "../lib/http";
import { extractSessionRefFromQrPayload, parseJoinPartyRefInput } from "../lib/url";
import type { Party, PartyMember, PlaybackSession } from "../types";

const ICON_HEADER_MINUS = "https://api.iconify.design/material-symbols/remove.svg";
const ICON_CAMERA = "https://api.iconify.design/material-symbols/photo-camera.svg";
const ICON_STAR = "https://api.iconify.design/material-symbols/star.svg";
const ICON_PLUS = "https://api.iconify.design/material-symbols/add.svg";
const ICON_EDIT = "https://api.iconify.design/material-symbols/edit.svg";
const ICON_SHARE = "https://api.iconify.design/material-symbols/ios-share.svg";
const ICON_COPY = "https://api.iconify.design/material-symbols/content-copy.svg";
const ICON_CLOSE_CIRCLE = "https://api.iconify.design/material-symbols/cancel.svg";
const PARTY_NAME_BASE_PATTERN = /^[A-Za-z0-9 ]+$/;
const PARTY_NAME_WITH_SUFFIX_PATTERN = /^[A-Za-z0-9 ]+#\d{6}$/;

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

interface PartyAuthResponse {
  party: Party;
  self: PartyMember;
  memberToken: string;
}

interface LinkPlaybackSessionResponse {
  session: PlaybackSession;
}

interface AutoJoinLocationState {
  autoJoinPartyId?: string;
  autoJoinPartyUrl?: string;
}

export function SetupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { partyId: joinPartyIdFromPath } = useParams<{ partyId?: string }>();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const autoJoinInFlightPartyIdRef = useRef<string | null>(null);
  const autoJoinHandledPartyIdRef = useRef<string | null>(null);
  const { state, actions } = useControllerFlow();

  const [nickname, setNickname] = useState(state.selfMember?.nickname ?? state.savedNickname ?? "");
  const [partyName, setPartyName] = useState(state.party?.partyName ?? "");
  const [seedPhrase, setSeedPhrase] = useState(state.playbackSession?.seedPhrase ?? "");
  const [scanPayload, setScanPayload] = useState("");

  const [partyActionPending, setPartyActionPending] = useState<"create" | "join" | null>(null);
  const [isLinking, setIsLinking] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isEditingNickname, setIsEditingNickname] = useState(false);
  const [isUpdatingNickname, setIsUpdatingNickname] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  const joinRefFromPath = useMemo(() => {
    const partyId = joinPartyIdFromPath?.trim();
    if (!partyId) {
      return null;
    }

    return {
      partyId,
      partyUrl: typeof window === "undefined" ? undefined : window.location.href,
    };
  }, [joinPartyIdFromPath]);

  const joinRefFromLocationState = useMemo(() => {
    const stateValue = location.state as AutoJoinLocationState | null;
    const partyId = stateValue?.autoJoinPartyId?.trim();
    if (!partyId) {
      return null;
    }

    return {
      partyId,
      partyUrl: stateValue?.autoJoinPartyUrl?.trim() || undefined,
    };
  }, [location.state]);

  const joinRefFromUrl = useMemo(() => {
    if (joinRefFromPath) {
      return joinRefFromPath;
    }
    if (joinRefFromLocationState) {
      return joinRefFromLocationState;
    }
    if (typeof window === "undefined") {
      return null;
    }
    const params = new URLSearchParams(window.location.search);
    const raw =
      params.get("partyUrl") ??
      params.get("party_url") ??
      params.get("partyId") ??
      params.get("party_id") ??
      "";
    return raw ? parseJoinPartyRefInput(raw) : null;
  }, [joinRefFromLocationState, joinRefFromPath]);

  const hasPartyContext = Boolean(state.party && state.memberToken && state.selfMember);
  const hasLinkedSession = Boolean(state.playbackSession);
  const isPartyActionPending = partyActionPending !== null;
  const seedWordCount = seedPhrase
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0).length;
  const hasValidSeedPhraseInput = seedWordCount === 3;
  const hasValidQrPayload = Boolean(extractSessionRefFromQrPayload(scanPayload));
  const isJioReady = hasValidSeedPhraseInput || hasValidQrPayload;
  const isJoinFlow = Boolean(joinRefFromUrl || state.joinPartyRef);

  useEffect(() => {
    if (!joinRefFromPath) {
      return;
    }

    navigate("/setup", {
      replace: true,
      state: {
        autoJoinPartyId: joinRefFromPath.partyId,
        autoJoinPartyUrl: joinRefFromPath.partyUrl,
      } satisfies AutoJoinLocationState,
    });
  }, [joinRefFromPath, navigate]);

  useEffect(() => {
    if (joinRefFromPath) {
      return;
    }

    const partyId = joinRefFromLocationState?.partyId;
    if (!partyId) {
      return;
    }

    if (autoJoinHandledPartyIdRef.current === partyId) {
      return;
    }
    autoJoinHandledPartyIdRef.current = partyId;

    const isSameParty =
      state.party?.partyId === partyId && Boolean(state.selfMember && state.memberToken);
    const hasLinkedSessionForSameParty =
      isSameParty &&
      Boolean(state.playbackSession && state.playbackSession.linkedPartyId === partyId);

    if (hasLinkedSessionForSameParty) {
      navigate("/control", { replace: true });
      return;
    }

    if (isSameParty && state.party && state.selfMember && state.memberToken) {
      actions.setPartyContext({
        party: state.party,
        selfMember: state.selfMember,
        memberToken: state.memberToken,
      });
      setNickname(state.selfMember.nickname);
      setSeedPhrase("");
      setScanPayload("");
      setError(null);
      navigate("/setup", { replace: true, state: null });
      return;
    }

    if (autoJoinInFlightPartyIdRef.current === partyId) {
      return;
    }
    autoJoinInFlightPartyIdRef.current = partyId;

    const preferredNickname = (state.selfMember?.nickname ?? nickname).trim();
    let cancelled = false;

    const run = async () => {
      setError(null);
      setPartyActionPending("join");
      try {
        const response = await httpPost<PartyAuthResponse>("/api/v1/parties/join", {
          partyId,
          partyUrl: joinRefFromLocationState.partyUrl,
          nickname: preferredNickname || undefined,
        });

        if (cancelled) {
          return;
        }

        applyPartyAuthResponse(response);
        navigate("/setup", { replace: true, state: null });
      } catch (partyError) {
        if (cancelled) {
          return;
        }
        setError(partyError instanceof Error ? partyError.message : "Failed to join party.");
      } finally {
        if (autoJoinInFlightPartyIdRef.current === partyId) {
          autoJoinInFlightPartyIdRef.current = null;
        }
        if (!cancelled) {
          setPartyActionPending(null);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (autoJoinInFlightPartyIdRef.current === partyId) {
        autoJoinInFlightPartyIdRef.current = null;
      }
    };
  }, [
    actions,
    joinRefFromLocationState,
    joinRefFromPath,
    navigate,
    nickname,
    state.memberToken,
    state.party,
    state.playbackSession,
    state.selfMember,
  ]);

  const clearSetupState = (nextNickname: string, keepNicknameEditable: boolean) => {
    actions.leaveParty(nextNickname);
    setNickname(nextNickname);
    setPartyName("");
    setSeedPhrase("");
    setScanPayload("");
    setError(null);
    setScanError(null);
    setIsScanning(false);
    setIsEditingNickname(keepNicknameEditable);
    setIsUpdatingNickname(false);
  };

  const onReset = () => {
    clearSetupState("", false);
  };

  const onLeaveParty = () => {
    clearSetupState(state.selfMember?.nickname ?? nickname.trim(), true);
  };

  const applyPartyAuthResponse = (response: PartyAuthResponse) => {
    actions.setPartyContext({
      party: response.party,
      selfMember: response.self,
      memberToken: response.memberToken,
    });
    setNickname(response.self.nickname);
    setPartyName(response.party.partyName);
    setSeedPhrase("");
    setScanPayload("");
  };

  const onCreateParty = async () => {
    const trimmedNickname = nickname.trim();
    const currentPartyName = partyName.trim();
    if (!trimmedNickname) {
      setError("Nickname is required.");
      return;
    }
    if (!currentPartyName) {
      setError("Party name is required.");
      return;
    }
    if (!PARTY_NAME_BASE_PATTERN.test(currentPartyName)) {
      setError("Party name must contain only letters, numbers, and spaces.");
      return;
    }

    if (hasPartyContext) {
      return;
    }

    setError(null);
    setPartyActionPending("create");

    try {
      const response = await httpPost<PartyAuthResponse>("/api/v1/parties", {
        nickname: trimmedNickname,
        partyName: currentPartyName,
      });

      applyPartyAuthResponse(response);
    } catch (partyError) {
      setError(partyError instanceof Error ? partyError.message : "Failed to create party.");
    } finally {
      setPartyActionPending(null);
    }
  };

  const onJoinParty = async () => {
    const partyRef = joinRefFromUrl ?? state.joinPartyRef;
    const trimmedNickname = nickname.trim();
    const currentPartyName = partyName.trim();

    if (!partyRef) {
      if (!currentPartyName) {
        setError("Party name is required.");
        return;
      }
      if (!PARTY_NAME_WITH_SUFFIX_PATTERN.test(currentPartyName)) {
        setError("Party name must be in format <base>#<6 digits>.");
        return;
      }
    }

    if (hasPartyContext) {
      return;
    }

    setError(null);
    setPartyActionPending("join");

    try {
      const response = partyRef
        ? await httpPost<PartyAuthResponse>("/api/v1/parties/join", {
            partyId: partyRef.partyId,
            partyUrl: partyRef.partyUrl,
            nickname: trimmedNickname || undefined,
          })
        : await httpPost<PartyAuthResponse>("/api/v1/parties/join", {
            partyName: currentPartyName,
            nickname: trimmedNickname || undefined,
          });

      applyPartyAuthResponse(response);
    } catch (partyError) {
      setError(partyError instanceof Error ? partyError.message : "Failed to join party.");
    } finally {
      setPartyActionPending(null);
    }
  };

  const linkPlaybackSession = async (sessionRef: {
    sessionId?: number;
    seedPhrase?: string;
    videoDurationMs?: number;
  }) => {
    if (!state.memberToken) {
      setError("Create or join a party first.");
      return;
    }

    setError(null);
    setIsLinking(true);

    try {
      const linked = await httpPost<LinkPlaybackSessionResponse>(
        "/api/v1/playback-sessions/link",
        {
          sessionId: sessionRef.sessionId,
          seedPhrase: sessionRef.seedPhrase,
          videoDurationMs: sessionRef.videoDurationMs,
        },
        {
          memberToken: state.memberToken,
        },
      );
      if (state.party && state.selfMember) {
        actions.setParty({
          ...state.party,
          members: state.party.members.map((member) =>
            member.memberId === state.selfMember?.memberId
              ? { ...member, hasLinkedSession: true }
              : member,
          ),
        });
      }
      actions.setPlaybackSession(linked.session);
      setSeedPhrase(linked.session.seedPhrase);
      setScanPayload("");
      navigate("/control");
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : "Failed to link playback session.");
    } finally {
      setIsLinking(false);
    }
  };

  const onJio = async () => {
    if (!hasPartyContext) {
      setError("Create or join a party first.");
      return;
    }

    if (state.playbackSession) {
      navigate("/control");
      return;
    }

    const parsedFromScan = extractSessionRefFromQrPayload(scanPayload);
    if (parsedFromScan) {
      await linkPlaybackSession(parsedFromScan);
      return;
    }

    const trimmedSeed = seedPhrase.trim();
    if (!trimmedSeed) {
      setError("Enter seed phrase or scan QR payload.");
      return;
    }

    await linkPlaybackSession({ seedPhrase: trimmedSeed });
  };

  const onUnlinkSession = async () => {
    const sessionId = state.playbackSession?.sessionId;
    const memberToken = state.memberToken?.trim();
    if (sessionId === undefined) {
      return;
    }
    if (!memberToken) {
      setError("Create or join a party first.");
      return;
    }

    setError(null);
    setIsUnlinking(true);
    try {
      await httpPost(
        `/api/v1/playback-sessions/${encodeURIComponent(String(sessionId))}/unlink`,
        undefined,
        { memberToken },
      );
      if (state.party && state.selfMember && state.memberToken) {
        const nextParty = {
          ...state.party,
          members: state.party.members.map((member) =>
            member.memberId === state.selfMember?.memberId
              ? { ...member, hasLinkedSession: false }
              : member,
          ),
        };
        const nextSelfMember =
          nextParty.members.find((member) => member.memberId === state.selfMember?.memberId) ??
          state.selfMember;
        actions.setPartyContext({
          party: nextParty,
          selfMember: nextSelfMember,
          memberToken: state.memberToken,
        });
      }
      setNickname(state.selfMember?.nickname ?? nickname.trim());
      setSeedPhrase("");
      setScanPayload("");
      setScanError(null);
      setIsScanning(false);
    } catch (unlinkError) {
      setError(unlinkError instanceof Error ? unlinkError.message : "Failed to unlink playback session.");
    } finally {
      setIsUnlinking(false);
    }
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

  const onCopyShareUrl = async () => {
    if (!state.party?.shareUrl) {
      return;
    }

    try {
      await navigator.clipboard.writeText(state.party.shareUrl);
      setSnackbarMessage("Party link copied to clipboard.");
    } catch {
      setError("Failed to copy party link.");
    }
  };

  const onStartEditNickname = () => {
    setNickname(state.selfMember?.nickname ?? "");
    setError(null);
    setIsEditingNickname(true);
  };

  const onCancelEditNickname = () => {
    setNickname(state.selfMember?.nickname ?? "");
    setError(null);
    setIsEditingNickname(false);
  };

  const onUpdateNickname = async () => {
    if (!state.memberToken || !state.selfMember) {
      setError("Create or join a party first.");
      return;
    }

    const trimmedNickname = nickname.trim();
    if (!trimmedNickname) {
      setError("Nickname is required.");
      return;
    }

    if (trimmedNickname === state.selfMember.nickname) {
      setIsEditingNickname(false);
      return;
    }

    setError(null);
    setIsUpdatingNickname(true);

    try {
      const response = await httpPost<PartyAuthResponse>(
        "/api/v1/parties/me/nickname",
        { nickname: trimmedNickname },
        { memberToken: state.memberToken },
      );

      actions.refreshPartyContext({
        party: response.party,
        selfMember: response.self,
        memberToken: response.memberToken,
      });
      setNickname(response.self.nickname);
      setIsEditingNickname(false);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Failed to update nickname.");
    } finally {
      setIsUpdatingNickname(false);
    }
  };

  useEffect(() => {
    if (!isScanning) {
      return;
    }

    let stream: MediaStream | null = null;
    let intervalId: number | null = null;
    let cancelled = false;

    const run = async () => {
      setScanError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setScanError("Camera API unavailable in this browser.");
        return;
      }

      const detectorCtor = (window as Window & { BarcodeDetector?: BarcodeDetectorCtor })
        .BarcodeDetector;

      if (!detectorCtor) {
        setScanError("QR scanning is unavailable. Paste payload manually.");
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
          },
          audio: false,
        });

        const video = videoRef.current;
        if (!video) {
          throw new Error("Video preview unavailable.");
        }

        video.srcObject = stream;
        await video.play();

        const detector = new detectorCtor({ formats: ["qr_code"] });

        intervalId = window.setInterval(async () => {
          if (cancelled || !videoRef.current) {
            return;
          }
          try {
            const detected = await detector.detect(videoRef.current);
            const payload = detected.find((entry) => entry.rawValue?.trim())?.rawValue;
            if (!payload) {
              return;
            }

            setScanPayload(payload);
            setIsScanning(false);
          } catch {
            // Ignore decode frame errors.
          }
        }, 450);
      } catch (scanStartError) {
        setScanError(
          scanStartError instanceof Error
            ? scanStartError.message
            : "Unable to start QR scanner.",
        );
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, [isScanning]);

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
    if (hasLinkedSession) {
      setIsScanning(false);
    }
  }, [hasLinkedSession]);

  useEffect(() => {
    if (!state.party) {
      setPartyName("");
    }
  }, [state.party?.partyId]);

  return (
    <main className="figma-page">
      <header className="figma-header setup-header">
        <button className="icon-button ghost" type="button" onClick={onReset} aria-label="Reset setup">
          <img src={ICON_HEADER_MINUS} alt="" />
        </button>
        <p className="setup-header-title">Watch Jio</p>
        <span className="setup-header-spacer" aria-hidden />
      </header>

      <section className="figma-hero">
        <div className="setup-card">
          {hasPartyContext ? (
            isEditingNickname ? (
              <div className="field-stack">
                <div className="row-between compact-gap">
                  <input
                    className="text-input"
                    placeholder="Nickname"
                    value={nickname}
                    onChange={(event) => {
                      setNickname(event.target.value);
                      setError(null);
                    }}
                    disabled={isUpdatingNickname}
                  />
                  <button
                    className="icon-button brand"
                    type="button"
                    onClick={() => {
                      void onUpdateNickname();
                    }}
                    disabled={isUpdatingNickname}
                    aria-label="Save nickname"
                  >
                    <img src={ICON_STAR} alt="" />
                  </button>
                  <button
                    className="icon-button transparent"
                    type="button"
                    onClick={onCancelEditNickname}
                    disabled={isUpdatingNickname}
                    aria-label="Cancel nickname edit"
                  >
                    <img src={ICON_CLOSE_CIRCLE} alt="" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="joined-nickname-row">
                <p className="body-strong joined-nickname">{state.selfMember?.nickname}</p>
                <button
                  className="icon-button outline"
                  type="button"
                  onClick={onStartEditNickname}
                  aria-label="Edit nickname"
                >
                  <img src={ICON_EDIT} alt="" />
                </button>
              </div>
            )
          ) : (
            <div className="field-stack">
              <div className="row-between compact-gap">
                <input
                  className="text-input"
                  placeholder="Nickname"
                  value={nickname}
                  onChange={(event) => {
                    setNickname(event.target.value);
                    setError(null);
                  }}
                />
              </div>
              {!isJoinFlow ? (
                <input
                  className="text-input"
                  placeholder="Party Name"
                  value={partyName}
                  onChange={(event) => {
                    setPartyName(event.target.value);
                    setError(null);
                  }}
                />
              ) : null}
            </div>
          )}

          {!hasPartyContext ? (
            isJoinFlow ? (
              <button
                className="wide-button primary"
                type="button"
                disabled={isPartyActionPending}
                onClick={() => {
                  void onJoinParty();
                }}
              >
                <img src={ICON_STAR} alt="" className="button-icon" />
                {partyActionPending === "join" ? "Joining" : "Join Party"}
              </button>
            ) : (
              <div className="party-action-row">
                <button
                  className="party-join-inline"
                  type="button"
                  disabled={isPartyActionPending}
                  onClick={() => {
                    void onJoinParty();
                  }}
                >
                  <img src={ICON_PLUS} alt="" className="inline-action-icon" />
                  {partyActionPending === "join" ? "Joining" : "Join"}
                </button>
                <button
                  className="wide-button primary party-create-button"
                  type="button"
                  disabled={isPartyActionPending}
                  onClick={() => {
                    void onCreateParty();
                  }}
                >
                  <img src={ICON_STAR} alt="" className="button-icon" />
                  {partyActionPending === "create" ? "Creating" : "Create"}
                </button>
              </div>
            )
          ) : null}

          {hasPartyContext ? (
            <div className="joined-party-row">
              <p className="party-name-linklike">{state.party?.partyName}</p>
              <div className="row-icons joined-party-actions">
                <button className="icon-button brand" type="button" onClick={onCopyShareUrl} aria-label="Copy party link">
                  <img src={ICON_SHARE} alt="" />
                </button>
                <button className="icon-button outline" type="button" onClick={onCopyPartyName} aria-label="Copy party name">
                  <img src={ICON_COPY} alt="" />
                </button>
                <button className="icon-button outline" type="button" onClick={onLeaveParty} aria-label="Leave party">
                  <img src={ICON_CLOSE_CIRCLE} alt="" />
                </button>
              </div>
            </div>
          ) : null}

          <div className="row-between">
            <input
              className="text-input"
              placeholder="Show#"
              value={seedPhrase}
              disabled={hasLinkedSession}
              onChange={(event) => {
                setSeedPhrase(event.target.value);
                setError(null);
              }}
            />
            {hasLinkedSession ? (
              <button
                className="icon-button brand"
                type="button"
                onClick={() => {
                  void onUnlinkSession();
                }}
                disabled={isUnlinking}
                aria-label="Unlink playback session"
              >
                <img src={ICON_CLOSE_CIRCLE} alt="" />
              </button>
            ) : (
              <button
                className="icon-button brand"
                type="button"
                onClick={() => {
                  setIsScanning((current) => !current);
                  setScanError(null);
                }}
                aria-label="Scan playback QR"
              >
                <img src={ICON_CAMERA} alt="" />
              </button>
            )}
          </div>

          {scanPayload ? (
            <input
              className="text-input"
              value={scanPayload}
              onChange={(event) => setScanPayload(event.target.value)}
              placeholder="QR payload"
            />
          ) : null}

          {isScanning ? (
            <div className="scanner-wrap">
              <video className="scanner-preview" ref={videoRef} muted playsInline />
              <p className="body-secondary">Point camera to player QR code.</p>
            </div>
          ) : null}

          {hasLinkedSession ? (
            <button
              className="wide-button primary"
              type="button"
              onClick={() => navigate("/control")}
            >
              Back
            </button>
          ) : (
            <button
              className={`wide-button ${isJioReady ? "primary" : "disabled-style"}`}
              type="button"
              disabled={!hasPartyContext || !isJioReady || isLinking}
              onClick={() => {
                void onJio();
              }}
            >
              {isLinking ? "Linking" : "Jio!"}
            </button>
          )}

          {scanError ? <p className="error-text">{scanError}</p> : null}
          {error ? <p className="error-text">{error}</p> : null}
          {hasLinkedSession ? <p className="body-secondary">Playback session linked.</p> : null}
          {snackbarMessage ? <p className="snackbar">{snackbarMessage}</p> : null}
        </div>
      </section>
    </main>
  );
}
