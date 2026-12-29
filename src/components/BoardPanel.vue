<template>
  <div class="game-panel" :style="boardSizeStyle">
    <div
      ref="boardFrameRef"
      class="board-frame"
      :class="{ 'coordinates-outside': coordinateLabelMode === 'outside' }"
      :style="boardSizeStyle"
    >
      <div
        class="board-grid"
        ref="boardGridRef"
        :class="{ 'promotion-active': !!promotionPending }"
        @touchmove.prevent="handleBoardGridTouchMove($event)"
        @touchend="handleBoardGridTouchEnd($event)"
      >
        <template v-for="displayRow in 8" :key="`rank-${displayRow}`">
          <button
            v-for="displayCol in 8"
            :key="`${displayRow}-${displayCol}`"
            type="button"
            class="board-square"
            :class="{
              'draggable-piece':
                !promotionPending &&
                board[actualRow(displayRow - 1)]?.[actualCol(displayCol - 1)]?.color ===
                  currentTurn,
              'has-piece': !!board[actualRow(displayRow - 1)]?.[actualCol(displayCol - 1)],
            }"
            @mousedown="
              $emit(
                'square-mousedown',
                actualRow(displayRow - 1),
                actualCol(displayCol - 1),
                $event,
              )
            "
            @touchstart.prevent="
              handleSquareTouchStart(actualRow(displayRow - 1), actualCol(displayCol - 1), $event)
            "
            @mouseenter="
              $emit('square-mouseenter', actualRow(displayRow - 1), actualCol(displayCol - 1))
            "
            @mouseleave="$emit('square-mouseleave')"
            :data-row="actualRow(displayRow - 1)"
            :data-col="actualCol(displayCol - 1)"
            :aria-label="getSquareLabel(actualRow(displayRow - 1), actualCol(displayCol - 1))"
          >
            <img
              class="square-background base"
              draggable="false"
              :src="
                isWhiteSquare(actualRow(displayRow - 1), actualCol(displayCol - 1))
                  ? lightSquareTexture
                  : darkSquareTexture
              "
              alt=""
            />

            <img
              v-if="
                historyOverlayTextureAt(
                  actualRow(displayRow - 1),
                  actualCol(displayCol - 1),
                )
              "
              class="square-background overlay history"
              draggable="false"
              :src="
                historyOverlayTextureAt(
                  actualRow(displayRow - 1),
                  actualCol(displayCol - 1),
                )!
              "
              alt=""
            />

            <img
              v-if="
                moveOverlayTextureAt(actualRow(displayRow - 1), actualCol(displayCol - 1))
              "
              class="square-background overlay move"
              :class="{
                placeable: isMovePlaceableOverlay(
                  actualRow(displayRow - 1),
                  actualCol(displayCol - 1),
                ),
                'placeable-mirror': shouldMirrorMoveableOverlay(
                  actualRow(displayRow - 1),
                  actualCol(displayCol - 1),
                ),
              }"
              draggable="false"
              :src="
                moveOverlayTextureAt(actualRow(displayRow - 1), actualCol(displayCol - 1))!
              "
              alt=""
            />

            <img
              v-if="board[actualRow(displayRow - 1)]?.[actualCol(displayCol - 1)]"
              class="piece"
              draggable="false"
              :class="{
                'dragging-hidden':
                  isDragging &&
                  dragStartSquare?.row === actualRow(displayRow - 1) &&
                  dragStartSquare?.col === actualCol(displayCol - 1),
                'anim-hidden': isAnimationTarget(
                  actualRow(displayRow - 1),
                  actualCol(displayCol - 1),
                ),
              }"
              :src="
                getPieceImage(
                  board[actualRow(displayRow - 1)]?.[actualCol(displayCol - 1)]!,
                  board,
                  isDraw,
                  hasResigned,
                  timeoutWinner,
                )
              "
              :alt="board[actualRow(displayRow - 1)]?.[actualCol(displayCol - 1)]!.type"
            />

            <img
              v-if="markerAt(actualRow(displayRow - 1), actualCol(displayCol - 1))"
              class="marker"
              draggable="false"
              alt=""
              :src="markerAt(actualRow(displayRow - 1), actualCol(displayCol - 1))!.image"
            />

            <div
              v-if="coordinateLabelMode === 'inside' && displayCol === 1"
              class="coordinate-label rank"
              :class="
                isWhiteSquare(actualRow(displayRow - 1), actualCol(displayCol - 1))
                  ? 'text-black'
                  : 'text-white'
              "
            >
              {{ 8 - actualRow(displayRow - 1) }}
            </div>

            <div
              v-if="coordinateLabelMode === 'inside' && displayRow === 8"
              class="coordinate-label file"
              :class="
                isWhiteSquare(actualRow(displayRow - 1), actualCol(displayCol - 1))
                  ? 'text-black'
                  : 'text-white'
              "
            >
              {{ String.fromCharCode(97 + actualCol(displayCol - 1)) }}
            </div>
          </button>
        </template>
        <div
          v-if="movingPieces.length > 0 || capturedGhosts.length > 0"
          class="move-animation-layer"
          aria-hidden="true"
        >
          <div
            v-for="ghost in capturedGhosts"
            :key="`ghost-${ghost.id}`"
            class="animation-square captured"
            :style="squarePositionStyle(ghost.at)"
          >
            <img
              class="piece"
              draggable="false"
              alt=""
              :src="getPieceImage(ghost.piece, board, isDraw, hasResigned, timeoutWinner)"
            />
          </div>
          <div
            v-for="moving in movingPieces"
            :key="`moving-${moving.id}`"
            class="animation-square moving"
            :style="movingPieceStyle(moving)"
          >
            <img
              class="piece"
              draggable="false"
              alt=""
              :src="getPieceImage(moving.piece, board, isDraw, hasResigned, timeoutWinner)"
            />
          </div>
        </div>
        <div
          v-if="promotionPending"
          class="promotion-overlay"
          @click="$emit('cancel-promotion')"
        ></div>
        <Promotion
          v-if="promotionPending"
          :color="promotionPending.color"
          :style="promotionStyle ?? undefined"
          :is-flipped="isFlipped"
          @select="(piece: string) => $emit('apply-promotion', piece)"
        />
      </div>

      <div v-if="coordinateLabelMode === 'outside'" class="coordinates-outside-layer">
        <div class="coordinate-bottom-row">
          <span
            v-for="displayCol in 8"
            :key="`file-${displayCol}`"
            class="coordinate-label outer-file"
            :style="{ left: `${(displayCol - 0.5) * 12.5}%` }"
          >
            {{ displayedFile(displayCol) }}
          </span>
        </div>

        <div class="coordinate-side-col">
          <span
            v-for="displayRow in 8"
            :key="`rank-${displayRow}`"
            class="coordinate-label outer-rank"
            :style="{ top: `${(displayRow - 0.5) * 12.5}%` }"
          >
            {{ displayedRank(displayRow) }}
          </span>
        </div>
      </div>

      <button
        type="button"
        class="board-resize-handle"
        @pointerdown="handleResizePointerDown"
        @pointermove="handleResizePointerMove"
        @pointerup="handleResizePointerEnd"
        @pointercancel="handleResizePointerEnd"
        @keydown="handleResizeKeydown"
      >
        <span class="board-resize-icon" v-html="dragSvg"></span>
      </button>
    </div>

    <img
      v-if="isDragging && dragStartSquare"
      class="floating-piece"
      draggable="false"
      :src="
        getPieceImage(
          board[dragStartSquare.row]?.[dragStartSquare.col]!,
          board,
          isDraw,
          hasResigned,
          timeoutWinner,
        )
      "
      :style="{ left: mousePos.x + 'px', top: mousePos.y + 'px' }"
      alt=""
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch } from 'vue'
import type { Board, Color, Piece } from '../models/chess'
import Promotion from './Promotion.vue'
import type { CSSProperties } from 'vue'
import { boardMovePlaceable, boardWhite, boardGray, boardBlack } from '../assets/resourcePaths'
import dragSvg from '../assets/icon/drag.svg?raw'

const props = withDefaults(
  defineProps<{
    board: Board
    currentTurn: Color
    selectedSquare: { row: number; col: number } | null
    possibleMoves: { row: number; col: number }[]
    /** 叠加在棋盘上的额外图片（教程金币等），与棋子一样按格子渲染 */
    markers?: { row: number; col: number; image: string }[]
    isDragging: boolean
    dragStartSquare: { row: number; col: number } | null
    hoverSquare: { row: number; col: number } | null
    mousePos: { x: number; y: number }
    isMouseDown: boolean
    promotionPending: {
      color: 'white' | 'black'
      from: { row: number; col: number }
      to: { row: number; col: number }
    } | null
    promotionStyle: CSSProperties | null
    isDraw: boolean
    hasResigned: Color | null
    timeoutWinner: Color | null
    coordinateLabelMode: 'off' | 'inside' | 'outside'
    isFlipped: boolean
    theme?: 'light' | 'dark'
    premove?: { from: { row: number; col: number }; to: { row: number; col: number } } | null
    lastMove?: { from: { row: number; col: number }; to: { row: number; col: number } } | null
    canPremove?: boolean
    isChess960?: boolean
    getOverlayTexture: (
      board: Board,
      selectedSquare: { row: number; col: number } | null,
      possibleMoves: { row: number; col: number }[],
      isDragging: boolean,
      hoverSquare: { row: number; col: number } | null,
      row: number,
      col: number,
      premove?: { from: { row: number; col: number }; to: { row: number; col: number } } | null,
      canPremove?: boolean,
      isChess960?: boolean,
    ) => string | null
    getHistoryOverlayTexture: (
      row: number,
      col: number,
      lastMove?: { from: { row: number; col: number }; to: { row: number; col: number } } | null,
    ) => string | null
    getPieceImage: (
      piece: Piece,
      board: Board,
      isDraw: boolean,
      hasResigned: Color | null,
      timeoutWinner: Color | null,
    ) => string
    getSquareLabel: (row: number, col: number) => string
    isWhiteSquare: (row: number, col: number) => boolean
    boardSize?: number | null
    animateMoves?: boolean
  }>(),
  {
    animateMoves: true,
  },
)

const emit = defineEmits<{
  (e: 'update:pieceScale', value: number): void
  (e: 'update:boardSize', value: number): void
  (e: 'square-mousedown', row: number, col: number, event: MouseEvent): void
  (e: 'square-touchstart', row: number, col: number, event: TouchEvent): void
  (e: 'square-mouseenter', row: number, col: number): void
  (e: 'square-mouseleave'): void
  (e: 'board-touchmove', event: TouchEvent): void
  (e: 'board-touchend', event: TouchEvent): void
  (e: 'cancel-promotion'): void
  (e: 'apply-promotion', piece: string): void
}>()

const lightSquareTexture = computed(() => (props.theme === 'dark' ? boardGray : boardWhite))
const darkSquareTexture = computed(() => (props.theme === 'dark' ? boardBlack : boardGray))

const handleSquareTouchStart = (row: number, col: number, event: TouchEvent) => {
  emit('square-touchstart', row, col, event)
}

const handleBoardGridTouchMove = (event: TouchEvent) => {
  emit('board-touchmove', event)
}

const handleBoardGridTouchEnd = (event: TouchEvent) => {
  emit('board-touchend', event)
}

const actualRow = (displayRow: number): number => (props.isFlipped ? 7 - displayRow : displayRow)

const actualCol = (displayCol: number): number => (props.isFlipped ? 7 - displayCol : displayCol)

const displayedFile = (displayCol: number): string =>
  String.fromCharCode(97 + actualCol(displayCol - 1))

const displayedRank = (displayRow: number): string => `${8 - actualRow(displayRow - 1)}`

const markerAt = (row: number, col: number): { row: number; col: number; image: string } | null =>
  props.markers?.find((marker) => marker.row === row && marker.col === col) ?? null

const moveOverlayTextureAt = (row: number, col: number): string | null =>
  props.getOverlayTexture(
    props.board,
    props.selectedSquare,
    props.possibleMoves,
    props.isDragging,
    props.hoverSquare,
    row,
    col,
    props.premove,
    props.canPremove,
    props.isChess960,
  )

const historyOverlayTextureAt = (row: number, col: number): string | null => {
  if (moveOverlayTextureAt(row, col)) {
    return null
  }
  return props.getHistoryOverlayTexture(row, col, props.lastMove)
}

const isMovePlaceableOverlay = (row: number, col: number): boolean =>
  moveOverlayTextureAt(row, col) === boardMovePlaceable

const shouldMirrorMoveableOverlay = (row: number, col: number): boolean => {
  if (!isMovePlaceableOverlay(row, col)) {
    return false
  }
  const selected = props.selectedSquare
  if (!selected) {
    return false
  }
  const piece = props.board[selected.row]?.[selected.col]

  if (!piece) {
    return false
  }
  const topColor: Color = props.isFlipped ? 'white' : 'black'

  return piece.color === topColor
}

type Square = { row: number; col: number }
interface MovingPiece {
  id: number
  piece: Piece
  from: Square
  to: Square
}
interface CapturedGhost {
  id: number
  piece: Piece
  at: Square
}

const MOVE_ANIMATION_MS = 200
const movingPieces = ref<MovingPiece[]>([])
const capturedGhosts = ref<CapturedGhost[]>([])
let animationSeq = 0
let animationTimer: number | null = null

const copyBoardPieces = (board: Board): (Piece | null)[] => {
  const pieces: (Piece | null)[] = []
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row]?.[col]
      pieces.push(piece ? { ...piece } : null)
    }
  }
  return pieces
}

const pieceKey = (piece: Piece | null | undefined): string =>
  piece ? `${piece.color}:${piece.type}` : ''

let previousPieces = copyBoardPieces(props.board)
let observedDragFrom: Square | null = null

const clearMoveAnimation = () => {
  if (animationTimer !== null) {
    window.clearTimeout(animationTimer)
    animationTimer = null
  }
  if (movingPieces.value.length > 0) movingPieces.value = []
  if (capturedGhosts.value.length > 0) capturedGhosts.value = []
}

type DetectedMove = Omit<MovingPiece, 'id'>
type DetectedCapture = Omit<CapturedGhost, 'id'>

const detectMoves = (
  before: (Piece | null)[],
  after: Board,
): { moves: DetectedMove[]; captures: DetectedCapture[] } | null => {
  const vanished: { square: Square; piece: Piece }[] = []
  const appeared: { square: Square; piece: Piece }[] = []

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const oldPiece = before[row * 8 + col] ?? null
      const newPiece = after[row]?.[col] ?? null
      if (pieceKey(oldPiece) === pieceKey(newPiece)) continue
      if (oldPiece) vanished.push({ square: { row, col }, piece: oldPiece })
      if (newPiece) appeared.push({ square: { row, col }, piece: newPiece })
    }
  }

  // 大范围变化（新对局、载入局面等）不播放动画
  if (appeared.length === 0 || vanished.length === 0) return null
  if (appeared.length > 4 || vanished.length > 6) return null

  const used = new Set<number>()
  const distance = (a: Square, b: Square) =>
    Math.max(Math.abs(a.row - b.row), Math.abs(a.col - b.col))
  const findSource = (target: { square: Square; piece: Piece }, sameType: boolean): number => {
    let best = -1
    for (let i = 0; i < vanished.length; i++) {
      const candidate = vanished[i]!
      if (used.has(i) || candidate.piece.color !== target.piece.color) continue
      const expectedType = sameType ? target.piece.type : 'pawn'
      if (candidate.piece.type !== expectedType) continue
      if (
        best === -1 ||
        distance(candidate.square, target.square) < distance(vanished[best]!.square, target.square)
      ) {
        best = i
      }
    }
    return best
  }

  const moves: DetectedMove[] = []
  for (const target of appeared) {
    let source = findSource(target, true)
    // 升变：新出现的棋子来自同色的兵
    if (source === -1 && target.piece.type !== 'pawn') source = findSource(target, false)
    if (source === -1) continue
    used.add(source)
    const from = vanished[source]!.square
    if (from.row === target.square.row && from.col === target.square.col) continue
    moves.push({ piece: target.piece, from, to: target.square })
  }

  if (moves.length === 0) return null

  // 未被匹配的消失棋子即被吃掉的棋子：动画期间仍留在原格，棋子落下时才消失
  const captures = vanished
    .filter((_, index) => !used.has(index))
    .map((entry) => ({ piece: entry.piece, at: entry.square }))

  return { moves, captures }
}

const startMoveAnimation = (moves: DetectedMove[], captures: DetectedCapture[]) => {
  clearMoveAnimation()
  movingPieces.value = moves.map((move) => ({ ...move, id: ++animationSeq }))
  capturedGhosts.value = captures.map((capture) => ({ ...capture, id: ++animationSeq }))
  animationTimer = window.setTimeout(() => {
    animationTimer = null
    movingPieces.value = []
    capturedGhosts.value = []
  }, MOVE_ANIMATION_MS + 20)
}

watch(
  () => [props.board, props.isDragging, props.dragStartSquare] as const,
  ([board, dragging, dragStart]) => {
    const dragFrom = observedDragFrom
    observedDragFrom = dragging && dragStart ? { row: dragStart.row, col: dragStart.col } : null

    const before = previousPieces
    const changed = board.some((rank, row) =>
      rank.some((piece, col) => pieceKey(piece) !== pieceKey(before[row * 8 + col])),
    )
    if (!changed) return
    previousPieces = copyBoardPieces(board)

    const detected = props.animateMoves ? detectMoves(before, board) : null

    // 刚刚通过拖拽放下的棋子已经在目标格上，不再播放动画（王车易位中的车仍会移动）
    const moves =
      detected?.moves.filter(
        (move) => !dragFrom || move.from.row !== dragFrom.row || move.from.col !== dragFrom.col,
      ) ?? []

    if (!detected || moves.length === 0) {
      clearMoveAnimation()
      return
    }
    startMoveAnimation(moves, detected.captures)
  },
  { deep: true },
)

const isAnimationTarget = (row: number, col: number): boolean =>
  movingPieces.value.some((move) => move.to.row === row && move.to.col === col)

const displayIndex = (index: number): number => (props.isFlipped ? 7 - index : index)

const squarePositionStyle = (square: Square): CSSProperties => ({
  left: `${displayIndex(square.col) * 12.5}%`,
  top: `${displayIndex(square.row) * 12.5}%`,
})

const movingPieceStyle = (move: MovingPiece): CSSProperties => ({
  ...squarePositionStyle(move.to),
  '--move-dx': `${(displayIndex(move.from.col) - displayIndex(move.to.col)) * 100}%`,
  '--move-dy': `${(displayIndex(move.from.row) - displayIndex(move.to.row)) * 100}%`,
  animationDuration: `${MOVE_ANIMATION_MS}ms`,
})

const pieceScale = ref(1.5)
const boardGridRef = ref<HTMLElement | null>(null)
const boardFrameRef = ref<HTMLElement | null>(null)
// 棋盘尺寸默认由组件内部管理；父级传入 boardSize（v-model:board-size）时改为受控，
// 这样棋盘重挂载（例如教程切换到下一关）时能保留用户手动调整过的尺寸。
const internalBoardSize = ref<number | null>(null)
const boardSize = computed<number | null>(() =>
  props.boardSize !== undefined ? props.boardSize : internalBoardSize.value,
)
const boardSizeStyle = computed(() =>
  boardSize.value === null ? undefined : { width: `${boardSize.value}px` },
)
const setBoardSize = (size: number) => {
  if (props.boardSize !== undefined) emit('update:boardSize', size)
  else internalBoardSize.value = size
}
let boardResizeObserver: ResizeObserver | null = null
let resizePointerId: number | null = null
let resizeStartX = 0
let resizeStartY = 0
let resizeStartSize = 0

const clampBoardSize = (size: number): number => {
  const maximum = Math.max(160, Math.min(window.innerWidth - 32, window.innerHeight - 120))
  return Math.min(maximum, Math.max(200, size))
}

const handleResizePointerDown = (event: PointerEvent) => {
  if (event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  resizePointerId = event.pointerId
  resizeStartX = event.clientX
  resizeStartY = event.clientY
  resizeStartSize = boardFrameRef.value?.clientWidth ?? window.innerWidth * 0.8
  setBoardSize(resizeStartSize)
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
}

const handleResizePointerMove = (event: PointerEvent) => {
  if (event.pointerId !== resizePointerId) return
  const delta = (event.clientX - resizeStartX + (event.clientY - resizeStartY)) / 2
  setBoardSize(clampBoardSize(resizeStartSize + delta))
}

const handleResizePointerEnd = (event: PointerEvent) => {
  if (event.pointerId === resizePointerId) resizePointerId = null
}

const handleResizeKeydown = (event: KeyboardEvent) => {
  const increase = event.key === 'ArrowRight' || event.key === 'ArrowDown'
  const decrease = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
  if (!increase && !decrease) return
  event.preventDefault()
  const currentSize = boardFrameRef.value?.clientWidth ?? window.innerWidth * 0.8
  setBoardSize(clampBoardSize(currentSize + (increase ? 16 : -16)))
}

const updatePieceScale = () => {
  if (boardGridRef.value) {
    const currentSquareWidth = boardGridRef.value.clientWidth / 8
    const baseSquareSize = 90
    const baseScale = 1.5
    pieceScale.value = (currentSquareWidth / baseSquareSize) * baseScale
  }
}

onMounted(() => {
  updatePieceScale()
  if (boardGridRef.value) {
    boardResizeObserver = new ResizeObserver(updatePieceScale)
    boardResizeObserver.observe(boardGridRef.value)
  }
})

onUnmounted(() => {
  clearMoveAnimation()
  if (boardResizeObserver) {
    boardResizeObserver.disconnect()
  }
})

watch(pieceScale, (val) => {
  emit('update:pieceScale', val)
})
</script>

<style scoped>
.game-panel {
  width: max-content;
  max-width: none;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
}

.board-frame {
  position: relative;
  container-type: inline-size;
  width: 80vmin;
  aspect-ratio: 1 / 1;
  max-width: min(calc(100vw - 32px), calc(100vh - 120px));
  margin: 0 auto;
  box-sizing: border-box;
  overflow: visible;
}

.board-resize-handle {
  position: absolute;
  right: -20px;
  bottom: -20px;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: nwse-resize;
  touch-action: none;
  z-index: 20;
}

.board-resize-icon {
  position: absolute;
  inset: 10px;
  display: grid;
  place-items: center;
  color: var(--color-text-primary);
  opacity: 0.75;
  pointer-events: none;
}

.board-resize-icon :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}

@media (max-width: 767px) {
  .board-resize-handle {
    display: none;
  }
}

.board-resize-handle:focus-visible {
  outline: 2px solid var(--color-text-primary);
  outline-offset: 1px;
}

.board-frame.coordinates-outside {
  padding: 0;
}

.board-grid {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  grid-template-rows: repeat(8, minmax(0, 1fr));
  width: 100%;
  height: 100%;
  gap: 0;
  position: relative;
  touch-action: none;
}

.board-square {
  position: relative;
  overflow: visible;
  border: none;
  padding: 0;
  background: transparent;
  cursor: default;
}

.board-square:focus,
.board-square:focus-visible,
.board-square:active {
  outline: none !important;
  box-shadow: none !important;
}

.board-square.draggable-piece {
  cursor: grab;
}

.board-grid.promotion-active .piece {
  pointer-events: none;
  cursor: default;
}

.square-background,
.piece {
  display: block;
}

.square-background.base {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.square-background.overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
  pointer-events: none;
}

.square-background.overlay.history {
  z-index: 1;
}

.square-background.overlay.move {
  z-index: 2;
}

.square-background.overlay.placeable-mirror {
  transform: scaleY(-1);
}

.piece {
  position: absolute;
  left: 50%;
  bottom: 15%;
  transform: translateX(-50%) scale(var(--piece-scale));
  transform-origin: bottom center;
  pointer-events: auto;
  cursor: grab;
  z-index: 10;
  transition: opacity 0.1s ease;
  will-change: transform;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}

.piece.dragging-hidden {
  opacity: 0;
}

/* 动画期间目标格上的棋子先隐藏，由动画层中的棋子代替显示 */
.piece.anim-hidden {
  visibility: hidden;
}

.move-animation-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 15;
}

.animation-square {
  position: absolute;
  width: 12.5%;
  height: 12.5%;
  pointer-events: none;
}

.animation-square .piece {
  pointer-events: none;
}

.animation-square.captured {
  z-index: 0;
  opacity: 0.45;
}

.animation-square.moving {
  z-index: 2;
  animation-name: piece-move;
  animation-timing-function: cubic-bezier(0.25, 0.8, 0.35, 1);
  animation-fill-mode: both;
}

@keyframes piece-move {
  from {
    transform: translate(var(--move-dx), var(--move-dy));
  }
  to {
    transform: translate(0, 0);
  }
}

.marker {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 52%;
  height: 52%;
  object-fit: contain;
  transform: translate(-50%, -50%);
  pointer-events: none;
  z-index: 5;
}

.floating-piece {
  position: fixed;
  pointer-events: none;
  z-index: 9999;
  transform: translate(-50%, -50%) scale(var(--piece-scale));
}

.coordinate-label {
  position: absolute;
  font-size: 0.75rem;
  font-family: 'Unifont', monospace;
  line-height: 1;
  font-weight: bold;
  pointer-events: none;
  z-index: 5;
}

.coordinates-outside-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.coordinate-bottom-row {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -2.8cqi;
  height: 2cqi;
}

.coordinate-side-col {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -2.8cqi;
  width: 2cqi;
}

.coordinate-label.outer-file {
  position: absolute;
  transform: translateX(-50%);
  font-size: 1.7cqi;
  color: var(--color-text-secondary);
  text-align: center;
}

.coordinate-label.outer-rank {
  position: absolute;
  transform: translateY(-50%);
  font-size: 1.7cqi;
  color: var(--color-text-secondary);
  text-align: center;
  width: 100%;
}

.coordinate-label.rank {
  top: 2px;
  left: 4px;
}

.coordinate-label.file {
  bottom: 3px;
  right: 4px;
}

.coordinate-label.text-black {
  color: var(--color-coord-on-light);
}

.coordinate-label.text-white {
  color: var(--color-coord-on-dark);
}

.promotion-overlay {
  position: absolute;
  inset: 0;
  background: var(--color-overlay-medium);
  z-index: 50;
}
</style>
