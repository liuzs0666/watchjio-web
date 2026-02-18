export type ControllerFlowIntent = "create" | "join";

export type PlaybackRunState = "unspecified" | "playing" | "paused";

export interface PartyMember {
  memberId: string;
  nickname: string;
  joinedAt: string;
}

export interface Party {
  partyId: string;
  partyName: string;
  shareUrl: string;
  createdAt: string;
  members: PartyMember[];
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
  playerLinked: boolean;
  vlcRemoteControlUrl: string;
  personalOffsetSec: number;
  runState: PlaybackRunState;
  positionMs: number;
  lastAction: string | null;
}

export type ControllerCommand =
  | { kind: "start" }
  | { kind: "pause" }
  | { kind: "seekBy"; deltaMs: number };

export type DownlinkPlaybackCommand =
  | { kind: "started" }
  | { kind: "stopped" }
  | {
      kind: "seekToConsensus";
      consensusPositionMs: number;
    };

export type PartyNicknameUpdate = {
  kind: "memberNicknameUpdated";
  party: Party;
  memberId: string;
  oldNickname: string;
  newNickname: string;
};

export type PartyUpdate =
  | { kind: "newParticipantJoined"; party: Party }
  | PartyNicknameUpdate;

export interface ControllerDownlinkEnvelope {
  partyId: string;
  batchSequence: number;
  partyUpdates: PartyUpdate[];
  playbackCommands: DownlinkPlaybackCommand[];
}
