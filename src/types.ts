export type ControllerFlowIntent = "create" | "join";

export type PlaybackRunState = "unspecified" | "playing" | "paused";

export interface PartyMember {
  memberId: string;
  nickname: string;
  joinedAt: string;
  hasLinkedSession: boolean;
}

export interface Party {
  partyId: string;
  partyName: string;
  shareUrl: string;
  createdAt: string;
  members: PartyMember[];
}

export interface PlaybackSession {
  sessionId: number;
  seedPhrase: string;
  createdAt: string;
  expiresAt: string;
  linkedPartyId: string;
  videoDurationMs?: number;
}

export interface JoinPartyRef {
  partyId?: string;
  partyUrl?: string;
}

export interface ControllerFlowState {
  intent: ControllerFlowIntent | null;
  joinPartyRef: JoinPartyRef | null;
  savedNickname: string;
  party: Party | null;
  selfMember: PartyMember | null;
  memberToken: string | null;
  playbackSession: PlaybackSession | null;
  personalOffsetSec: number;
  runState: PlaybackRunState;
  positionMs: number;
  lastAction: string | null;
}

export type ControllerCommand =
  | { kind: "start" }
  | { kind: "pause" }
  | { kind: "seekBy"; deltaMs: number }
  | { kind: "setPersonalOffset"; offsetSec: number };

export type DownlinkPlaybackCommand =
  | { kind: "started" }
  | { kind: "stopped" }
  | { kind: "linkSucceeded" }
  | { kind: "seekRelative"; deltaMs: number }
  | {
      kind: "setPersonalOffset";
      memberId: string;
      memberNickname: string;
      offsetMs: number;
    };

export type PartyNicknameUpdate = {
  kind: "memberNicknameUpdated";
  party: Party;
  memberId: string;
  oldNickname: string;
  newNickname: string;
};

export type PartyMemberSessionLinkUpdate = {
  kind: "memberSessionLinkUpdated";
  party: Party;
  memberId: string;
  hasLinkedSession: boolean;
};

export type PartyUpdate =
  | { kind: "newParticipantJoined"; party: Party }
  | PartyNicknameUpdate
  | PartyMemberSessionLinkUpdate;

export interface ControllerDownlinkEnvelope {
  sessionId: number;
  batchSequence: number;
  partyUpdates: PartyUpdate[];
  playbackCommands: DownlinkPlaybackCommand[];
}
