// Iterative Deepening（迭代加深搜索）
// 从深度 1 开始逐步增加搜索深度，直到达到最大深度或超时
// 核心优势：
//   1. 时间控制：任何时候超时都能返回当前最佳走法
//   2. 走法排序优化：浅层搜索结果为深层搜索提供更好的走法排序
//   3. 配合置换表，深层搜索可复用浅层搜索结果
import {
  canCaptureEnPassant,
  getEnPassantFileAfterDoublePush,
  getPositionKey,
  type Color,
  type Square,
} from '../chess'
import { INF, MATE_SCORE } from './types'
import type { AIDetailedMove, RootAlternativeOptions, RootSearchResult } from './types'
import { oppositeColor } from './zobrist'
import { hashAfterMove } from './zobrist'
import { makeMove, unmakeMove } from './boardChange'
import { generateLegalMoves } from './moveGeneration'
import { scoreMoveForOrdering } from './moveOrdering'
import { alphaBeta } from './alphaBeta'
import {
  board,
  searchColor,
  searchHash,
  searchStopped,
  searchCastlingRights,
  checkTimeLimit,
  extendSearchTimeLimit,
  getKingRow,
  getKingCol,
  updateTrackingAfterMove,
  restoreTracking,
  trackedWhiteKingRow,
  trackedWhiteKingCol,
  trackedBlackKingRow,
  trackedBlackKingCol,
  trackedMaterial,
  computeMaterialDelta,
  setSearchHash,
  setSearchCastlingRights,
  addRepetition,
  removeRepetition,
} from './searchState'

export function iterativeDeepening(
  initialEpTarget: { row: number; col: number } | null,
  lastMove: { from: Square; to: Square } | null,
  maxDepth: number,
  moveHint: AIDetailedMove | null = null,
  options: RootAlternativeOptions = {},
): RootSearchResult | null {
  const kRow = getKingRow(searchColor)
  const kCol = getKingCol(searchColor)
  const moves = generateLegalMoves(board, searchColor, initialEpTarget, false, lastMove, kRow, kCol)
  if (moves.length === 0) return null

  let bestMove: AIDetailedMove = moves[0]!
  let bestScore = -INF
  let bestDepth = 0

  const numMoves = moves.length
  const rootScores: number[] = new Array(numMoves)
  for (let i = 0; i < numMoves; i++) {
    rootScores[i] = scoreMoveForOrdering(moves[i]!, null, board, 0)
  }
  const rootIndices = Array.from({ length: numMoves }, (_, i) => i)
  rootIndices.sort((a, b) => rootScores[b]! - rootScores[a]!)
  if (moveHint) {
    const hintIndex = moves.findIndex(
      (move) =>
        move.fromRow === moveHint.fromRow &&
        move.fromCol === moveHint.fromCol &&
        move.toRow === moveHint.toRow &&
        move.toCol === moveHint.toCol &&
        move.special === moveHint.special &&
        move.promotion === moveHint.promotion,
    )
    if (hintIndex >= 0) {
      rootIndices.splice(rootIndices.indexOf(hintIndex), 1)
      rootIndices.unshift(hintIndex)
    }
  }

  const opponentColorVal = oppositeColor(searchColor)
  const oldEpFile =
    initialEpTarget && canCaptureEnPassant(board, searchColor, initialEpTarget)
      ? initialEpTarget.col
      : null

  const rootMoveScores: number[] = Array.from({ length: numMoves }, () => -INF)

  const searchRootMove = (
    move: AIDetailedMove,
    childDepth: number,
    childAlpha: number,
    childBeta: number,
  ): number => {
    const savedWKR = trackedWhiteKingRow
    const savedWKC = trackedWhiteKingCol
    const savedBKR = trackedBlackKingRow
    const savedBKC = trackedBlackKingCol
    const savedMat = trackedMaterial
    const savedCastling = searchCastlingRights

    const idPiece = board[move.fromRow]![move.fromCol]!
    const idNextEpFile =
      idPiece.type === 'pawn' && Math.abs(move.toRow - move.fromRow) === 2
        ? getEnPassantFileAfterDoublePush(
            board,
            { row: move.fromRow, col: move.fromCol },
            { row: move.toRow, col: move.toCol },
          )
        : null

    const oldHash = searchHash
    const hashResult = hashAfterMove(board, oldHash, move, oldEpFile, idNextEpFile, savedCastling)
    setSearchHash(hashResult.hash)
    setSearchCastlingRights(hashResult.castlingRights)

    const matDelta = computeMaterialDelta(move)
    const { changes, newEnPassantTarget } = makeMove(board, move)
    updateTrackingAfterMove(move, matDelta)

    const newLastMove: { from: Square; to: Square } = {
      from: { row: move.fromRow, col: move.fromCol },
      to: { row: move.toRow, col: move.toCol },
    }
    const childPositionKey = getPositionKey(board, opponentColorVal, newLastMove)
    addRepetition(childPositionKey)

    const score = -alphaBeta(
      childDepth,
      childAlpha,
      childBeta,
      newEnPassantTarget,
      newLastMove,
      opponentColorVal,
      childPositionKey,
    )

    removeRepetition(childPositionKey)
    unmakeMove(board, changes)
    setSearchHash(oldHash)
    setSearchCastlingRights(savedCastling)
    restoreTracking(savedWKR, savedWKC, savedBKR, savedBKC, savedMat)

    return score
  }

  const collectAlternatives = (
    best: AIDetailedMove,
    bestScoreVal: number,
    bestDepthVal: number,
  ): AIDetailedMove[] => {
    const margin = options.alternativeMargin ?? 0
    if (margin <= 0 || bestDepthVal <= 0) return []
    if (Math.abs(bestScoreVal) >= MATE_SCORE - 1000) return []

    const threshold = bestScoreVal - margin
    extendSearchTimeLimit(options.extraTimeMs ?? 0)

    const alternatives: AIDetailedMove[] = []
    for (let idx = 0; idx < rootIndices.length; idx++) {
      const moveIdx = rootIndices[idx]!
      const move = moves[moveIdx]!
      if (move === best) continue
      // 上界都达不到门槛的走法不可能入选，跳过验证
      if (rootMoveScores[moveIdx]! < threshold) continue
      if (checkTimeLimit()) break
      const score = searchRootMove(move, bestDepthVal - 1, -threshold - 1, -threshold)
      // 超时时 alphaBeta 返回 0（结果不可信），直接停止收集
      if (searchStopped) break
      if (score > threshold) alternatives.push(move)
    }
    return alternatives
  }

  const buildResult = (): RootSearchResult => ({
    bestMove,
    score: bestScore,
    depth: bestDepth,
    alternatives: collectAlternatives(bestMove, bestScore, bestDepth),
  })

  for (let depth = 1; depth <= maxDepth; depth++) {
    let localBestMove: AIDetailedMove = moves[rootIndices[0]!]!
    let localBestScore = -INF
    let alpha = -INF
    const iterScores: number[] = Array.from({ length: numMoves }, () => -INF)

    for (let idx = 0; idx < rootIndices.length; idx++) {
      if (checkTimeLimit()) {
        return buildResult()
      }

      const moveIdx = rootIndices[idx]!
      const move = moves[moveIdx]!
      const score = searchRootMove(move, depth - 1, -INF, -alpha)
      iterScores[moveIdx] = score

      if (score > localBestScore) {
        localBestScore = score
        localBestMove = move
      }
      if (score > alpha) {
        alpha = score
      }
    }

    if (!searchStopped) {
      bestMove = localBestMove
      bestScore = localBestScore
      bestDepth = depth
      for (let i = 0; i < numMoves; i++) rootMoveScores[i] = iterScores[i]!

      // 为下一次迭代重新排序根节点走法
      for (let i = 0; i < numMoves; i++) {
        rootScores[i] = scoreMoveForOrdering(moves[i]!, bestMove, board, depth + 1)
      }
      rootIndices.sort((a, b) => rootScores[b]! - rootScores[a]!)

      if (bestScore > MATE_SCORE - 100 || bestScore < -MATE_SCORE + 100) {
        return buildResult()
      }
    } else {
      return buildResult()
    }
  }

  return buildResult()
}
