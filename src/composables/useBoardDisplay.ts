import { ref, onMounted, onUnmounted } from 'vue'
import type { Board, Piece, Color, Move } from '../models/chess'
import { isWhiteSquare, isCheckmate, isKingInCheck } from '../models/chess'
import {
  boardMoveHover,
  boardPremoveHighlighted,
  boardPremoveHover,
  boardPremoveCapture,
  boardPremovePlaceable,
  boardMoveCapture,
  boardMovePlaceable,
  boardMoveCastling,
  boardPremoveCastling,
  boardMovePromote,
  boardPremovePromote,
  pieceImg,
} from '../assets/resourcePaths'

export function useBoardDisplay() {
  const isFlipped = ref(false)

  const getActualRow = (displayRow: number): number => {
    return isFlipped.value ? 7 - displayRow : displayRow
  }

  const getActualCol = (displayCol: number): number => {
    return isFlipped.value ? 7 - displayCol : displayCol
  }

  const getDisplayedFile = (displayCol: number): string => {
    return String.fromCharCode(97 + getActualCol(displayCol - 1))
  }

  const getDisplayedRank = (displayRow: number): string => {
    return `${8 - getActualRow(displayRow - 1)}`
  }

const getOverlayTexture = (
  board: Board,
  selectedSquare: { row: number; col: number } | null,
  possibleMoves: Move[],
  isDragging: boolean,
  hoverSquare: { row: number; col: number } | null,
  row: number,
  col: number,
  premove?: { from: { row: number; col: number }; to: { row: number; col: number } } | null,
  canPremove?: boolean,
  isChess960 = false,
): string | null => {
  const move = possibleMoves.find(
    (candidate) => candidate.row === row && candidate.col === col,
  )
  const targetPiece = board[row]?.[col] ?? null
   const selectedPiece = selectedSquare ? board[selectedSquare.row]?.[selectedSquare.col] ?? null : null
   const isCapture =
     move !== undefined && targetPiece !== null && selectedPiece?.color !== targetPiece.color

   if (isDragging && selectedSquare?.row === row && selectedSquare.col === col) {
     return canPremove ? boardPremoveHover : boardMoveHover
   }

  const isCastlingRookSquare = possibleMoves.some(
    (candidate) =>
      candidate.special === 'castle' &&
      selectedSquare !== null &&
      candidate.rookFrom?.row === row &&
      candidate.rookFrom.col === col &&
      (isChess960 || Math.abs(candidate.rookFrom.col - selectedSquare.col) <= 2),
  )

  if (isCastlingRookSquare) {
    if (hoverSquare?.row === row && hoverSquare?.col === col) {
      return canPremove ? boardPremoveHover : boardMoveHover
    }
    return canPremove ? boardPremoveCastling : boardMoveCastling
  }

  const isPromotionTarget =
    move !== undefined &&
    selectedPiece?.type === 'pawn' &&
    row === (selectedPiece.color === 'white' ? 0 : 7)

  if (isPromotionTarget) {
    if (hoverSquare?.row === row && hoverSquare?.col === col) {
      return canPremove ? boardPremoveHover : boardMoveHover
    }
    return canPremove ? boardPremovePromote : boardMovePromote
  }

  if (isCapture) {
    if (hoverSquare?.row === row && hoverSquare?.col === col) {
      return canPremove ? boardPremoveHover : boardMoveHover
    }
    return canPremove ? boardPremoveCapture : boardMoveCapture
  }

  if (premove && premove.to.row === row && premove.to.col === col) {
    return boardPremoveHighlighted
  }

  if (premove && premove.from.row === row && premove.from.col === col) {
    return canPremove ? boardPremoveHover : boardMoveHover
  }

  if (selectedSquare?.row === row && selectedSquare?.col === col) {
    return canPremove ? boardPremoveHover : boardMoveHover
  }

  const isOnlyCastlingDestination =
    isChess960 &&
    possibleMoves.some(
      (candidate) => candidate.special === 'castle' && candidate.row === row && candidate.col === col,
    ) &&
    !possibleMoves.some(
      (candidate) => candidate.special !== 'castle' && candidate.row === row && candidate.col === col,
    )

  if (isOnlyCastlingDestination) {
    return null
  }

  if (move) {
    if (hoverSquare?.row === row && hoverSquare?.col === col) {
      return canPremove ? boardPremoveHover : boardMoveHover
    }
    return canPremove ? boardPremovePlaceable : boardMovePlaceable
  }

  return null
}

const getHistoryOverlayTexture = (
  row: number,
  col: number,
  lastMove?: { from: { row: number; col: number }; to: { row: number; col: number } } | null,
): string | null => {
  if (!lastMove) {
    return null
  }
  if (
    (lastMove.from.row === row && lastMove.from.col === col) ||
    (lastMove.to.row === row && lastMove.to.col === col)
  ) {
    return boardMoveHover
  }
  return null
}

  const getPieceImage = (
    piece: Piece,
    board: Board,
    isDraw: boolean,
    hasResigned: Color | null,
    timeoutWinner: Color | null,
  ): string => {
    if (piece.type === 'king') {
      if (isDraw) {
        return pieceImg(`king_draw`, piece.color)
      }
      if (hasResigned && piece.color === hasResigned) {
        return pieceImg(`king_checkmate`, piece.color)
      }
      if (timeoutWinner && piece.color !== timeoutWinner) {
        return pieceImg(`king_checkmate`, piece.color)
      }
      if (isCheckmate(board, piece.color)) {
        return pieceImg(`king_checkmate`, piece.color)
      }
      if (isKingInCheck(board, piece.color)) {
        return pieceImg(`king_check`, piece.color)
      }
    }
    return pieceImg(piece.type, piece.color)
  }

  const pieceScale = ref(1.5)
  const boardGridRef = ref<HTMLElement | null>(null)
  let boardResizeObserver: ResizeObserver | null = null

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
    if (boardResizeObserver) {
      boardResizeObserver.disconnect()
    }
  })

  const getSquareLabel = (row: number, col: number): string => {
    const file = String.fromCharCode(97 + col)
    const rank = 8 - row
    return `${file}${rank}`
  }

  return {
    isFlipped,
    getActualRow,
    getActualCol,
    getDisplayedFile,
    getDisplayedRank,
    getOverlayTexture,
    getHistoryOverlayTexture,
    getPieceImage,
    pieceScale,
    boardGridRef,
    getSquareLabel,
    isWhiteSquare,
    updatePieceScale,
  }
}