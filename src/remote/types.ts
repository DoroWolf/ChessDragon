import type { Board, Color, PieceType } from '../models/chess'

export type RemoteRole = 'host' | 'guest'

export type RemoteLinkKind = 'local' | 'webrtc'

export type RemoteConnectionState =
  | 'idle'
  | 'creating'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'opponent-left'
  | 'closed'
  | 'error'

export type RemoteErrorCode = 'not-found' | 'code-taken' | 'connection-failed' | 'protocol-mismatch'

export interface RemoteSquare {
  row: number
  col: number
}

export interface ClockSnapshot {
  whiteTimeSeconds: number | null
  blackTimeSeconds: number | null
  activeColor: Color | null
  hasGameStarted: boolean
  clockStarted: boolean
  timeoutWinner: Color | null
  at: number
}

export interface RoomConfigPayload {
  roomCode: string
  boardMode: 'standard' | 'chess960' | 'custom'
  fen: string
  isChess960: boolean
  timeMinutes: number
  incrementSeconds: number
  hostColor: Color
  startingTurn: Color
  startingFullmoveNumber: number
  halfmoveClock: number
}

export const PROTOCOL_VERSION = 2

export interface RemoteStateSnapshot {
  board: Board
  currentTurn: Color
  lastMove: { from: RemoteSquare; to: RemoteSquare } | null
  halfmoveClock: number
  moveHistory: string[]
  positionHistory?: string[]
  startingTurn: Color
  clock: ClockSnapshot
}

export type RemoteMessage =
  | { type: 'hello'; protocol: number; role: RemoteRole }
  | { type: 'welcome'; protocol: number; config: RoomConfigPayload }
  | { type: 'ready' }
  | {
      type: 'move'
      ply: number
      from: RemoteSquare
      to: RemoteSquare
      promotion?: PieceType
      positionKey: string
      clock: ClockSnapshot
    }
  | { type: 'clock'; clock: ClockSnapshot }
  | { type: 'undo-request' }
  | { type: 'undo-response'; accepted: boolean }
  | { type: 'draw-offer' }
  | { type: 'draw-response'; accepted: boolean }
  | { type: 'resign'; color: Color }
  | { type: 'rematch-request' }
  | { type: 'rematch-response'; accepted: boolean }
  | { type: 'commit'; kind: 'undo' | 'draw' | 'rematch' }
  | { type: 'cancel-request' }
  | { type: 'state'; snapshot: RemoteStateSnapshot }
  | { type: 'ping' }
  | { type: 'pong' }
  | { type: 'visibility'; hidden: boolean }
  | { type: 'bye'; reason?: 'room-full' | 'leaving' }

export type RemoteMessageType = RemoteMessage['type']
