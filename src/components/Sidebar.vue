<template>
  <aside class="sidebar">
    <RemoteRoomCard
      v-if="isRemote && roomCode"
      :room-code="roomCode"
      :state="remoteState"
      :link-kind="remoteLinkKind"
      variant="compact"
    />

    <ChessClock
      :is-clock-enabled="isClockEnabled"
      :white-time-seconds="whiteTimeSeconds"
      :black-time-seconds="blackTimeSeconds"
      :active-color="activeColor"
      :has-game-started="hasGameStarted"
      :is-game-over="isGameOver"
      :test-id="clockTestId"
    />

    <div class="material-row">
      <div class="material-diff">
        <span v-if="materialDiffText" class="material-diff-text">{{ materialDiffText }}</span>
        <span v-else class="material-diff-text"></span>
      </div>
      <button
        type="button"
        class="btn btn-flip"
        :title="t('sidebar.flipBoard')"
        @click="$emit('toggle-flip')"
      >
        <span class="btn-icon" v-html="refreshSvg"></span>
        <span>{{ t('sidebar.flipBoard') }}</span>
      </button>
    </div>

    <div
      class="card game-status"
      :class="{ 'turn-black': currentTurn === 'black', 'turn-white': currentTurn === 'white' }"
    >
      <div v-if="gameStatus" class="status-message">{{ gameStatus }}</div>
      <div v-else class="current-turn">
        {{
          t('sidebar.turnToMove', {
            side: currentTurn === 'white' ? t('sidebar.sideWhite') : t('sidebar.sideBlack'),
          })
        }}
      </div>
    </div>

    <div v-if="isGameOver" class="button-group">
      <button type="button" class="btn" :title="t('sidebar.home')" @click="$emit('back-to-home')">
        <span class="btn-icon" v-html="homeSvg"></span>
      </button>
      <button
        type="button"
        class="btn btn-primary"
        :title="t('sidebar.restart')"
        @click="$emit('restart')"
      >
        <span class="btn-icon" v-html="refreshSvg"></span>
      </button>
      <button
        type="button"
        class="btn"
        :class="{ 'btn-success': isCopied }"
        :title="t('sidebar.copyPgn')"
        :disabled="!pgnText"
        @click="copyPGN"
      >
        <span class="btn-icon" v-html="isCopied ? checkSvg : exportPgnSvg"></span>
      </button>
    </div>
    <div v-else class="button-group">
      <button
        type="button"
        class="btn btn-warning"
        :title="t('sidebar.undo')"
        :disabled="isUndoDisabled"
        @click="$emit('undo')"
      >
        <span class="btn-icon" v-html="undoSvg"></span>
      </button>
      <button
        type="button"
        class="btn"
        :class="isClaimableDraw ? 'btn-success' : 'btn-primary'"
        :title="isClaimableDraw ? t('sidebar.claimDraw') : t('sidebar.offerDraw')"
        :disabled="isDrawOfferDisabled"
        @click="handleDrawClick"
      >
        <span class="btn-icon" v-html="drawSvg"></span>
      </button>
      <button
        v-if="!isUndoUnlocked"
        type="button"
        class="btn btn-danger"
        :title="t('sidebar.home')"
        @click="handleHomeClick"
      >
        <span class="btn-icon" v-html="homeSvg"></span>
      </button>
      <button
        v-else
        type="button"
        class="btn btn-danger"
        :title="t('sidebar.resign')"
        :disabled="isGameActionDisabled"
        @click="handleResignClick"
      >
        <span class="btn-icon" v-html="resignSvg"></span>
      </button>
    </div>

    <div v-if="showConfirmModal" class="modal-backdrop">
      <div class="card dialog-box">
        <p class="dialog-message">{{ confirmMessage }}</p>
        <div class="dialog-buttons">
          <button type="button" class="btn" @click="cancelConfirm">{{ t('common.cancel') }}</button>
          <button type="button" class="btn btn-primary" @click="executeConfirm">
            {{ t('common.confirm') }}
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Board, Color, PieceType } from '../models/chess'
import type { RemoteConnectionState, RemoteLinkKind } from '../remote/types'
import ChessClock from './ChessClock.vue'
import RemoteRoomCard from './RemoteRoomCard.vue'
import { useI18n } from '../composables/useI18n'
import homeSvg from '../assets/icon/home.svg?raw'
import refreshSvg from '../assets/icon/refresh.svg?raw'
import exportPgnSvg from '../assets/icon/export_pgn.svg?raw'
import checkSvg from '../assets/icon/check.svg?raw'
import undoSvg from '../assets/icon/undo.svg?raw'
import drawSvg from '../assets/icon/draw.svg?raw'
import resignSvg from '../assets/icon/resign.svg?raw'

interface Props {
  isClockEnabled?: boolean
  moveHistory: string[]
  currentTurn: Color
  startingTurn?: Color
  startingFullmoveNumber?: number
  gameStatus?: string
  halfmoveClock?: number
  positionCount?: number
  isGameOver?: boolean
  isFlipped: boolean
  isSoundEnabled: boolean
  coordinateLabelMode: 'off' | 'inside' | 'outside'
  board?: Board | null
  materialBoard?: Board | null
  playerColor?: Color
  whiteTimeSeconds?: number | null
  blackTimeSeconds?: number | null
  activeColor?: Color | null
  clockTestId?: string
  hasGameStarted?: boolean
  movedColors?: Record<Color, boolean>
  gameMode?: 'ai' | 'human' | 'remote'
  dialogueText?: string
  dialogueKey?: number
  theme?: 'light' | 'dark'
  gameResult?: string
  pgnVariant?: string | null
  pgnStartFen?: string
  isRemote?: boolean
  roomCode?: string
  remoteState?: RemoteConnectionState
  remoteLinkKind?: RemoteLinkKind | null
}

interface MovePair {
  number: number
  white: string
  black?: string
}

const props = withDefaults(defineProps<Props>(), {
  isClockEnabled: true,
  gameStatus: undefined,
  halfmoveClock: 0,
  positionCount: 1,
  isGameOver: false,
  isFlipped: false,
  isSoundEnabled: true,
  coordinateLabelMode: 'inside',
  board: null,
  playerColor: 'white',
  whiteTimeSeconds: null,
  blackTimeSeconds: null,
  activeColor: null,
  clockTestId: 'sidebar-chess-clock',
  hasGameStarted: false,
  movedColors: () => ({ white: false, black: false }),
  gameMode: 'human',
  startingTurn: 'white',
  startingFullmoveNumber: 1,
  dialogueText: '',
  dialogueKey: 0,
  theme: 'light',
  gameResult: '',
  isRemote: false,
  roomCode: '',
  remoteState: 'idle',
  remoteLinkKind: null,
})

const { t } = useI18n()

const emit = defineEmits<{
  undo: []
  draw: []
  resign: []
  restart: []
  'back-to-home': []
  'toggle-flip': []
  'update:isSoundEnabled': [value: boolean]
  'update:coordinateLabelMode': [value: 'off' | 'inside' | 'outside']
}>()

const isCopied = ref(false)

const showConfirmModal = ref(false)
const confirmMessage = ref('')
const pendingAction = ref<'draw' | 'resign' | 'home' | null>(null)

const hasHumanMoved = computed(() => props.movedColors.white || props.movedColors.black)
  
const isUndoUnlocked = computed(() => {
  const moved = props.movedColors
  if (props.gameMode === 'human') return hasHumanMoved.value
  if (props.gameMode === 'ai' || props.gameMode === 'remote') {
    return props.playerColor === 'black' ? moved.black : moved.white
  }
  return moved.white || moved.black
})

const isUndoDisabled = computed(() => {
  if (props.moveHistory.length === 0 || props.isGameOver || !!props.gameStatus) return true
  // 黑方执棋 + AI 模式：只剩 AI 第一步时禁止撤销，避免死锁
  if (props.gameMode === 'ai' && props.playerColor === 'black' && props.moveHistory.length <= 1)
    return true
  return false
})

const isGameActionDisabled = computed(() => {
  const hasStarted = props.hasGameStarted || (props.gameMode === 'human' && hasHumanMoved.value)
  return !hasStarted || props.isGameOver || !!props.gameStatus
})

const isDrawOfferDisabled = computed(() => {
  if (isGameActionDisabled.value) return true
  if (isClaimableDraw.value) return false
  if (props.gameMode === 'ai') return true
  return false
})

const isClaimableDraw = computed(() => {
  return props.halfmoveClock >= 100 || props.positionCount >= 3
})

const movePairs = computed<MovePair[]>(() => {
  const pairs: MovePair[] = []
  let firstPairedMove = 0
  if (props.startingTurn === 'black' && props.moveHistory.length > 0) {
    pairs.push({
      number: props.startingFullmoveNumber,
      white: '',
      black: props.moveHistory[0],
    })
    firstPairedMove = 1
  }

  for (let i = firstPairedMove; i < props.moveHistory.length; i += 2) {
    pairs.push({
      number:
        props.startingFullmoveNumber +
        Math.floor((i + (props.startingTurn === 'black' ? 1 : 0)) / 2),
      white: props.moveHistory[i] || '...',
      black: props.moveHistory[i + 1],
    })
  }
  return pairs
})

const escapePgnTagValue = (value: string): string =>
  value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

const pgnText = computed(() => {
  const moves = movePairs.value
    .map((pair) => {
      if (pair.black && !pair.white) return `${pair.number}... ${pair.black}`
      return pair.black
        ? `${pair.number}. ${pair.white} ${pair.black}`
        : `${pair.number}. ${pair.white}`
    })
    .join(' ')

  if (!moves) return ''

  const movetext = props.gameResult ? `${moves} ${props.gameResult}` : moves
  if (!props.pgnVariant || !props.pgnStartFen) return movetext

  const tags = [
    `[Variant "${props.pgnVariant}"]`,
    '[SetUp "1"]',
    `[FEN "${escapePgnTagValue(props.pgnStartFen)}"]`,
  ].join('\n')
  return `${tags}\n\n${movetext}`
})

const copyPGN = async () => {
  if (!pgnText.value) return
  try {
    await navigator.clipboard.writeText(pgnText.value)
    isCopied.value = true
  } catch {
    const textarea = document.createElement('textarea')
    textarea.value = pgnText.value
    document.body.appendChild(textarea)
    textarea.select()
    document.execCommand('copy')
    document.body.removeChild(textarea)
    isCopied.value = true
  } finally {
    setTimeout(() => {
      isCopied.value = false
    }, 1000)
  }
}

const handleDrawClick = () => {
  if (isClaimableDraw.value) {
    emit('draw')
  } else if (props.gameMode !== 'ai') {
    confirmMessage.value = t('sidebar.confirmOfferDraw')
    pendingAction.value = 'draw'
    showConfirmModal.value = true
  }
}

const handleResignClick = () => {
  if (props.gameMode === 'human') {
    const turnName = props.currentTurn === 'white' ? t('sidebar.sideWhite') : t('sidebar.sideBlack')
    confirmMessage.value = t('sidebar.confirmResignWithSide', { side: turnName })
  } else {
    confirmMessage.value = t('sidebar.confirmResign')
  }
  pendingAction.value = 'resign'
  showConfirmModal.value = true
}

const handleHomeClick = () => {
  confirmMessage.value = t('sidebar.confirmBackToHome')
  pendingAction.value = 'home'
  showConfirmModal.value = true
}

const executeConfirm = () => {
  if (pendingAction.value === 'draw') {
    emit('draw')
  } else if (pendingAction.value === 'resign') {
    emit('resign')
  } else if (pendingAction.value === 'home') {
    emit('back-to-home')
  }
  cancelConfirm()
}

const cancelConfirm = () => {
  showConfirmModal.value = false
  confirmMessage.value = ''
  pendingAction.value = null
}

const PIECE_UNICODE: Record<PieceType, { white: string; black: string }> = {
  pawn: { white: '♙', black: '♟' },
  rook: { white: '♖', black: '♜' },
  knight: { white: '♘', black: '♞' },
  bishop: { white: '♗', black: '♝' },
  queen: { white: '♕', black: '♛' },
  king: { white: '♔', black: '♚' },
}

// 暗色主题下，实心（黑）与空心（白）字形互换
const pieceGlyphs = computed<Record<PieceType, { white: string; black: string }>>(() => {
  if (props.theme !== 'dark') return PIECE_UNICODE
  return Object.fromEntries(
    (Object.entries(PIECE_UNICODE) as [PieceType, { white: string; black: string }][]).map(
      ([type, glyph]) => [type, { white: glyph.black, black: glyph.white }],
    ),
  ) as Record<PieceType, { white: string; black: string }>
})

const PIECE_VALUE: Record<PieceType, number> = {
  pawn: 1,
  knight: 3,
  bishop: 3,
  rook: 5,
  queen: 9,
  king: 0,
}

const INITIAL_PIECES: Record<PieceType, number> = {
  pawn: 8,
  rook: 2,
  knight: 2,
  bishop: 2,
  queen: 1,
  king: 1,
}

const formatPieceIcons = (pieces: string[], limit = 10): string => {
  if (pieces.length <= limit) {
    return pieces.join('')
  }
  return pieces.slice(0, limit).join('') + '…'
}

const materialDiffText = computed(() => {
  const board = props.materialBoard ?? props.board
  if (!board) return ''

  const whiteCounts: Record<PieceType, number> = {
    pawn: 0,
    rook: 0,
    knight: 0,
    bishop: 0,
    queen: 0,
    king: 0,
  }
  const blackCounts: Record<PieceType, number> = {
    pawn: 0,
    rook: 0,
    knight: 0,
    bishop: 0,
    queen: 0,
    king: 0,
  }

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r]?.[c] ?? null
      if (piece && piece.type !== 'king') {
        if (piece.color === 'white') {
          whiteCounts[piece.type]++
        } else {
          blackCounts[piece.type]++
        }
      }
    }
  }

  const whiteLost: Record<PieceType, number> = {
    pawn: INITIAL_PIECES.pawn - whiteCounts.pawn,
    rook: INITIAL_PIECES.rook - whiteCounts.rook,
    knight: INITIAL_PIECES.knight - whiteCounts.knight,
    bishop: INITIAL_PIECES.bishop - whiteCounts.bishop,
    queen: INITIAL_PIECES.queen - whiteCounts.queen,
    king: 0,
  }
  const blackLost: Record<PieceType, number> = {
    pawn: INITIAL_PIECES.pawn - blackCounts.pawn,
    rook: INITIAL_PIECES.rook - blackCounts.rook,
    knight: INITIAL_PIECES.knight - blackCounts.knight,
    bishop: INITIAL_PIECES.bishop - blackCounts.bishop,
    queen: INITIAL_PIECES.queen - blackCounts.queen,
    king: 0,
  }

  let netScore = 0
  for (const type of ['pawn', 'knight', 'bishop', 'rook', 'queen'] as PieceType[]) {
    netScore += (blackLost[type] - whiteLost[type]) * PIECE_VALUE[type]
  }

  const whiteDisplay: string[] = []
  const blackDisplay: string[] = []

  const displayOrder: PieceType[] = ['queen', 'rook', 'bishop', 'knight', 'pawn']

  for (const type of displayOrder) {
    const wLost = whiteLost[type]
    const bLost = blackLost[type]

    const net = wLost - bLost
    if (net > 0) {
      for (let i = 0; i < net; i++) {
        blackDisplay.push(pieceGlyphs.value[type].black)
      }
    } else if (net < 0) {
      for (let i = 0; i < -net; i++) {
        whiteDisplay.push(pieceGlyphs.value[type].white)
      }
    }
  }

  if (whiteDisplay.length === 0 && blackDisplay.length === 0) {
    return ''
  }

  const useWhitePerspective = props.gameMode === 'human' || props.playerColor === 'white'
  const isWhitePlayer = useWhitePerspective
  const myPieces = isWhitePlayer ? whiteDisplay : blackDisplay
  const opponentPieces = isWhitePlayer ? blackDisplay : whiteDisplay

  const scoreFromMyPerspective = isWhitePlayer ? netScore : -netScore
  const scoreSign = scoreFromMyPerspective > 0 ? '+' : scoreFromMyPerspective < 0 ? '' : ''
  const scoreStr = scoreFromMyPerspective !== 0 ? `${scoreSign}${scoreFromMyPerspective}` : ''

  const parts: string[] = []
  if (opponentPieces.length > 0) {
    parts.push(formatPieceIcons(opponentPieces, 10))
  }
  if (myPieces.length > 0) {
    parts.push(formatPieceIcons(myPieces, 10))
  }
  if (scoreStr) {
    parts.push(scoreStr)
  }

  return parts.join(' ')
})
</script>

<style scoped>
.sidebar {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1rem;
  width: 100%;
  max-width: 350px;
  color: var(--color-text-primary);
}

.game-status {
  padding: 0.75rem;
  text-align: center;
  font-weight: bold;
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}

.game-status.turn-black {
  background-color: var(--color-board-dark);
  color: var(--color-board-light);
}

.game-status.turn-black .status-message,
.game-status.turn-black .current-turn {
  color: var(--color-board-light);
}

.game-status.turn-white {
  background-color: var(--color-board-light);
  color: var(--color-board-dark);
}

.game-status.turn-white .status-message,
.game-status.turn-white .current-turn {
  color: var(--color-board-dark);
}

.status-message,
.current-turn {
  font-size: 0.9rem;
}

.material-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.material-diff {
  font-size: 1rem;
  min-height: 1.5rem;
  line-height: 1.5rem;
  display: flex;
  align-items: center;
  margin-left: 2px;
  flex: 1;
}
.flip-sidebar-btn {
  padding: 0.2rem 0.5rem;
  flex-shrink: 0;
}

.button-group {
  display: flex;
  flex-direction: row;
  gap: 0.5rem;
  width: 100%;
}

.button-group .btn {
  flex: 1;
  width: auto;
  padding: 0.35rem 0.15rem;
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  background-color: var(--color-overlay-heavy);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.dialog-box {
  background: var(--color-surface);
  padding: 1.5rem;
  max-width: 280px;
  width: 90%;
  text-align: center;
}

.dialog-message {
  font-size: 0.85rem;
  margin: 0 0 1rem;
  line-height: 1.3;
}

.dialog-buttons {
  display: flex;
  justify-content: space-around;
  gap: 0.5rem;
}

.dialog-buttons .btn {
  flex: 1;
  font-size: 0.9rem;
  padding: 0.25rem 0.5rem;
}

.settings-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-bottom: 1rem;
  text-align: left;
}

.setting-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.8rem;
}

.setting-label {
  font-weight: bold;
}

.custom-checkbox {
  width: 1rem;
  height: 1rem;
  cursor: pointer;
}

.select-wrapper {
  width: auto;
}

.btn-flip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  line-height: 1;
  padding: 0.4rem 0.6rem;
}

.btn-flip .btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.8em;
  height: 1.8rem;
  flex-shrink: 0;
}

.btn-icon :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}

.button-group .btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.15em;
}
</style>
