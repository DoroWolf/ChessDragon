// Enhanced Search（增强搜索，仅高等级使用）
// 在基础 Alpha-Beta 之上加入常见的现代搜索技术：
//   - PVS（主变例搜索）+ 根节点渴望窗口（Aspiration Windows）
//   - 将军延伸（Check Extension）
//   - 空着裁剪（Null-Move Pruning）、反向无益裁剪（Reverse Futility Pruning）
//   - 无益裁剪（Futility Pruning）、后期走法裁剪 / 减枝（LMP / LMR）
//   - 静态搜索中跳过明显亏损的吃子
//   - 基于 Zobrist 哈希的重复局面检测（避免每个节点构造局面字符串）
//   - 置换表中的将杀分按距根节点的层数校正
import { canCaptureEnPassant, getEnPassantFileAfterDoublePush } from '../chess'
import type { Board, Color, PieceType, Square } from '../chess'
import {
  INF,
  MATE_SCORE,
  MAX_DEPTH,
  PIECE_VALUES,
  TT_ALPHA,
  TT_BETA,
  TT_EXACT,
  TT_MASK,
} from './types'
import type { AIDetailedMove, RootAlternativeOptions, RootSearchResult } from './types'
import {
  computeHash,
  hashAfterMove,
  oppositeColor,
  zobristBlackToMove,
  zobristEnPassant,
} from './zobrist'
import { makeMove, unmakeMove } from './boardChange'
import { generateLegalMoves, isSquareAttackedFast, movesMatch } from './moveGeneration'
import { scoreMoveForOrdering } from './moveOrdering'
import { killerMoves, recordKillerMove, recordHistory } from './killerHistory'
import { tt, storeTT } from './transpositionTable'
import { evaluateBoardInternal } from './evaluation'
import {
  board,
  searchColor,
  searchHash,
  searchCastlingRights,
  searchStopped,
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
  incSearchNodes,
  debugStats,
} from './searchState'

const MATE_BOUND = MATE_SCORE - 1000
const MAX_PLY = MAX_DEPTH - 4

const FUTILITY_MARGIN = [0, 130, 240, 340]
const REVERSE_FUTILITY_MARGIN = 90

/** LMR 减枝量表：reduction[depth][moveNumber] */
const LMR_TABLE: number[][] = Array.from({ length: MAX_DEPTH }, (_, d) =>
  Array.from({ length: 64 }, (_, m) =>
    d === 0 || m === 0 ? 0 : Math.floor(0.75 + (Math.log(d) * Math.log(m)) / 2.25),
  ),
)

// ---- 重复局面检测 ----
const historyHashes = new Set<number>()
const pathHashes: number[] = Array.from({ length: MAX_DEPTH + 8 }, () => 0)

const KEY_TYPE: Record<string, PieceType> = {
  p: 'pawn',
  r: 'rook',
  n: 'knight',
  b: 'bishop',
  q: 'queen',
  k: 'king',
}

/** 将 getPositionKey 生成的局面 key 还原为与搜索一致的 Zobrist 哈希 */
function hashFromPositionKey(key: string): number | null {
  const parts = key.split('|')
  if (parts.length !== 4) return null
  const [turnText, rowsText, castlingText, epText] = parts as [
    string,
    string,
    string,
    string,
  ]
  const turn: Color = turnText === 'black' ? 'black' : 'white'
  const rows = rowsText.split('/')
  if (rows.length !== 8) return null
  const b: Board = rows.map((row) =>
    row.split(',').map((cell) => {
      if (cell === '__') return null
      if (cell.length !== 2) return null
      const type = KEY_TYPE[cell[0] ?? '']
      if (!type) return null
      const colorChar = cell[1]
      if (colorChar !== 'w' && colorChar !== 'b') return null
      return {
        type,
        color: colorChar === 'w' ? ('white' as const) : ('black' as const),
        hasMoved: false,
      }
    }),
  )
  if (b.some((row) => row.length !== 8)) return null

  // key 中已经只记录「实际可合法吃过路兵」时才存在的过路兵目标
  let epFile: number | null = null
  if (epText !== '-') {
    if (epText.length !== 2) return null
    const epRow = Number(epText[0])
    const epCol = Number(epText[1])
    if (!Number.isInteger(epRow) || epRow < 0 || epRow > 7) return null
    if (!Number.isInteger(epCol) || epCol < 0 || epCol > 7) return null
    epFile = epCol
  }

  let castling = 0
  if (castlingText !== '-') {
    for (const ch of castlingText) {
      if (ch === 'K') castling |= 1
      else if (ch === 'Q') castling |= 2
      else if (ch === 'k') castling |= 4
      else if (ch === 'q') castling |= 8
      else return null
    }
  }

  return computeHash(b, turn, epFile, castling)
}

function initRepetition(positionHistory: readonly string[]): void {
  historyHashes.clear()
  // 最后一个 key 为当前根局面，由 pathHashes[0] 记录
  for (let i = 0; i < positionHistory.length - 1; i++) {
    const h = hashFromPositionKey(positionHistory[i]!)
    if (h !== null) historyHashes.add(h)
  }
}

function isRepetition(hash: number, ply: number): boolean {
  for (let p = ply - 2; p >= 0; p -= 2) {
    if (pathHashes[p] === hash) return true
  }
  return historyHashes.has(hash)
}

// ---- 计时：每 1024 个节点检查一次时间 ----
let nodeCounter = 0
function timeUp(): boolean {
  if (searchStopped) return true
  if ((++nodeCounter & 1023) === 0) return checkTimeLimit()
  return false
}

// ---- 将杀分的置换表校正 ----
function scoreToTT(score: number, ply: number): number {
  if (score >= MATE_BOUND) return score + ply
  if (score <= -MATE_BOUND) return score - ply
  return score
}

function scoreFromTT(score: number, ply: number): number {
  if (score >= MATE_BOUND) return score - ply
  if (score <= -MATE_BOUND) return score + ply
  return score
}

function hasNonPawnMaterial(color: Color): boolean {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r]![c]
      if (p && p.color === color && p.type !== 'pawn' && p.type !== 'king') return true
    }
  }
  return false
}

function capturedPieceOf(move: AIDetailedMove) {
  if (move.special === 'castle') return null
  return move.special === 'enPassant'
    ? board[move.fromRow]![move.toCol]
    : board[move.toRow]![move.toCol]
}

// ---- 静态搜索 ----
function quiescence(
  alpha: number,
  beta: number,
  ply: number,
  enPassantTarget: Square | null,
  lastMove: { from: Square; to: Square } | null,
  color: Color,
): number {
  if (timeUp()) return 0
  incSearchNodes()

  const kRow = getKingRow(color)
  const kCol = getKingCol(color)
  const opponent = oppositeColor(color)
  const inCheck = isSquareAttackedFast(board, kRow, kCol, opponent)

  let standPat = -INF
  if (!inCheck) {
    standPat = evaluateBoardInternal(board, color, enPassantTarget !== null)
    if (standPat >= beta || ply >= MAX_PLY) return standPat
    if (standPat > alpha) alpha = standPat
  } else if (ply >= MAX_PLY) {
    return evaluateBoardInternal(board, color, enPassantTarget !== null)
  }

  const moves = generateLegalMoves(board, color, enPassantTarget, !inCheck, lastMove, kRow, kCol)
  if (moves.length === 0) {
    if (inCheck) return -MATE_SCORE + ply
    return standPat
  }

  const n = moves.length
  const scores: number[] = []
  for (let i = 0; i < n; i++) {
    const m = moves[i]!
    const victim = capturedPieceOf(m)
    const attacker = board[m.fromRow]![m.fromCol]!
    const victimVal = victim ? PIECE_VALUES[victim.type]! : 0
    scores[i] = victimVal * 10 - PIECE_VALUES[attacker.type]! / 10 + (m.promotion ? 9000 : 0)
  }
  const order = Array.from({ length: n }, (_, i) => i)
  order.sort((a, b) => scores[b]! - scores[a]!)

  const savedWKR = trackedWhiteKingRow
  const savedWKC = trackedWhiteKingCol
  const savedBKR = trackedBlackKingRow
  const savedBKC = trackedBlackKingCol
  const savedMat = trackedMaterial
  const oldEpFile =
    enPassantTarget && canCaptureEnPassant(board, color, enPassantTarget)
      ? enPassantTarget.col
      : null
  let best = standPat

  for (let idx = 0; idx < n; idx++) {
    const move = moves[order[idx]!]!
    const piece = board[move.fromRow]![move.fromCol]!

    if (!inCheck) {
      const victim = capturedPieceOf(move)
      const victimVal = victim ? PIECE_VALUES[victim.type]! : 0
      const promotionBonus = move.promotion ? 800 : 0
      // Delta 裁剪
      if (standPat + victimVal + promotionBonus + 200 < alpha) continue
      // 用高价值子吃受保护的低价值子：大概率亏损，跳过
      if (
        !move.promotion &&
        PIECE_VALUES[piece.type]! > victimVal + 50 &&
        isSquareAttackedFast(board, move.toRow, move.toCol, opponent)
      ) {
        continue
      }
    }

    const nextEpFile =
      piece.type === 'pawn' && Math.abs(move.toRow - move.fromRow) === 2
        ? getEnPassantFileAfterDoublePush(
            board,
            { row: move.fromRow, col: move.fromCol },
            { row: move.toRow, col: move.toCol },
          )
        : null
    const oldHash = searchHash
    const oldCastling = searchCastlingRights
    const hashResult = hashAfterMove(board, oldHash, move, oldEpFile, nextEpFile, oldCastling)
    setSearchHash(hashResult.hash)
    setSearchCastlingRights(hashResult.castlingRights)

    const matDelta = computeMaterialDelta(move)
    const { changes, newEnPassantTarget } = makeMove(board, move)
    updateTrackingAfterMove(move, matDelta)

    const score = -quiescence(
      -beta,
      -alpha,
      ply + 1,
      newEnPassantTarget,
      { from: { row: move.fromRow, col: move.fromCol }, to: { row: move.toRow, col: move.toCol } },
      opponent,
    )

    unmakeMove(board, changes)
    setSearchHash(oldHash)
    setSearchCastlingRights(oldCastling)
    restoreTracking(savedWKR, savedWKC, savedBKR, savedBKC, savedMat)

    if (searchStopped) return 0

    if (score > best) best = score
    if (score >= beta) return score
    if (score > alpha) alpha = score
  }

  // 被将军且所有应将走法都已搜索：best 至少为某个应将走法的分数
  return best
}

// ---- 主搜索（PVS） ----
function pvs(
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  enPassantTarget: Square | null,
  lastMove: { from: Square; to: Square } | null,
  color: Color,
  allowNull: boolean,
): number {
  if (timeUp()) return 0

  const hash = searchHash
  const isPV = beta - alpha > 1

  if (ply > 0) {
    if (isRepetition(hash, ply)) return 0
    // 将杀距离裁剪
    const mAlpha = Math.max(alpha, -MATE_SCORE + ply)
    const mBeta = Math.min(beta, MATE_SCORE - ply - 1)
    if (mAlpha >= mBeta) return mAlpha
    alpha = mAlpha
    beta = mBeta
  }
  pathHashes[ply] = hash

  const opponent = oppositeColor(color)
  const kRow = getKingRow(color)
  const kCol = getKingCol(color)
  const inCheck = isSquareAttackedFast(board, kRow, kCol, opponent)

  if (ply >= MAX_PLY) return evaluateBoardInternal(board, color, enPassantTarget !== null)

  // 将军延伸
  if (inCheck) depth++
  if (depth <= 0) return quiescence(alpha, beta, ply, enPassantTarget, lastMove, color)

  incSearchNodes()

  // 置换表
  let ttMove: AIDetailedMove | null = null
  const entry = tt[hash & TT_MASK]
  if (entry && entry.hash === hash) {
    ttMove = entry.bestMove
    if (!isPV && entry.depth >= depth) {
      const s = scoreFromTT(entry.score, ply)
      if (entry.flag === TT_EXACT) return s
      if (entry.flag === TT_BETA && s >= beta) return s
      if (entry.flag === TT_ALPHA && s <= alpha) return s
    }
  }

  const staticEval = inCheck ? -INF : evaluateBoardInternal(board, color, enPassantTarget !== null)

  if (!isPV && !inCheck) {
    // 反向无益裁剪：静态分远高于 beta 时直接返回
    if (
      depth <= 4 &&
      Math.abs(beta) < MATE_BOUND &&
      staticEval - REVERSE_FUTILITY_MARGIN * depth >= beta
    ) {
      return staticEval
    }

    // 空着裁剪
    if (allowNull && depth >= 3 && staticEval >= beta && hasNonPawnMaterial(color)) {
      const reduction = depth >= 7 ? 4 : 3
      let nullHash = hash ^ zobristBlackToMove
      if (enPassantTarget && canCaptureEnPassant(board, color, enPassantTarget)) {
        nullHash ^= zobristEnPassant[enPassantTarget.col]!
      }
      setSearchHash(nullHash >>> 0)
      const score = -pvs(
        depth - 1 - reduction,
        -beta,
        -beta + 1,
        ply + 1,
        null,
        null,
        opponent,
        false,
      )
      setSearchHash(hash)
      if (searchStopped) return 0
      if (score >= beta) return score >= MATE_BOUND ? beta : score
    }
  }

  const moves = generateLegalMoves(board, color, enPassantTarget, false, lastMove, kRow, kCol)
  if (moves.length === 0) return inCheck ? -MATE_SCORE + ply : 0

  const n = moves.length
  const orderScores: number[] = []
  for (let i = 0; i < n; i++) {
    orderScores[i] = scoreMoveForOrdering(moves[i]!, ttMove, board, ply)
  }
  const order = Array.from({ length: n }, (_, i) => i)
  order.sort((a, b) => orderScores[b]! - orderScores[a]!)

  const savedWKR = trackedWhiteKingRow
  const savedWKC = trackedWhiteKingCol
  const savedBKR = trackedBlackKingRow
  const savedBKC = trackedBlackKingCol
  const savedMat = trackedMaterial
  const savedCastling = searchCastlingRights
  const oldEpFile =
    enPassantTarget && canCaptureEnPassant(board, color, enPassantTarget)
      ? enPassantTarget.col
      : null

  const canPruneQuiets = !isPV && !inCheck
  const futile = canPruneQuiets && depth <= 3 && staticEval + FUTILITY_MARGIN[depth]! <= alpha
  const lmpLimit = 3 + depth * depth
  const killers = killerMoves[ply]

  let bestScore = -INF
  let bestMove: AIDetailedMove | null = null
  let flag = TT_ALPHA
  let searched = 0
  let quietsSearched = 0

  for (let idx = 0; idx < n; idx++) {
    const move = moves[order[idx]!]!
    const piece = board[move.fromRow]![move.fromCol]!
    const isQuiet = !capturedPieceOf(move) && !move.promotion

    const nextEpFile =
      piece.type === 'pawn' && Math.abs(move.toRow - move.fromRow) === 2
        ? getEnPassantFileAfterDoublePush(
            board,
            { row: move.fromRow, col: move.fromCol },
            { row: move.toRow, col: move.toCol },
          )
        : null
    const hashResult = hashAfterMove(board, hash, move, oldEpFile, nextEpFile, savedCastling)
    setSearchHash(hashResult.hash)
    setSearchCastlingRights(hashResult.castlingRights)

    const matDelta = computeMaterialDelta(move)
    const { changes, newEnPassantTarget } = makeMove(board, move)
    updateTrackingAfterMove(move, matDelta)

    const givesCheck = isSquareAttackedFast(
      board,
      getKingRow(opponent),
      getKingCol(opponent),
      color,
    )

    const restore = () => {
      unmakeMove(board, changes)
      setSearchHash(hash)
      setSearchCastlingRights(savedCastling)
      restoreTracking(savedWKR, savedWKC, savedBKR, savedBKC, savedMat)
    }

    // 无益裁剪 / 后期走法裁剪（只针对不将军的安静走法）
    if (
      searched > 0 &&
      isQuiet &&
      !givesCheck &&
      canPruneQuiets &&
      bestScore > -MATE_BOUND &&
      (futile || (depth <= 4 && quietsSearched >= lmpLimit))
    ) {
      restore()
      continue
    }

    const newLastMove = {
      from: { row: move.fromRow, col: move.fromCol },
      to: { row: move.toRow, col: move.toCol },
    }

    let score: number
    if (searched === 0) {
      score = -pvs(
        depth - 1,
        -beta,
        -alpha,
        ply + 1,
        newEnPassantTarget,
        newLastMove,
        opponent,
        true,
      )
    } else {
      let reduction = 0
      if (
        depth >= 3 &&
        searched >= 3 &&
        isQuiet &&
        !inCheck &&
        !givesCheck &&
        !movesMatch(killers?.[0] ?? null, move) &&
        !movesMatch(killers?.[1] ?? null, move)
      ) {
        reduction = LMR_TABLE[Math.min(depth, MAX_DEPTH - 1)]![Math.min(searched, 63)]!
        if (isPV) reduction--
        if (reduction > depth - 2) reduction = depth - 2
        if (reduction < 0) reduction = 0
      }

      score = -pvs(
        depth - 1 - reduction,
        -alpha - 1,
        -alpha,
        ply + 1,
        newEnPassantTarget,
        newLastMove,
        opponent,
        true,
      )
      if (score > alpha && reduction > 0) {
        score = -pvs(
          depth - 1,
          -alpha - 1,
          -alpha,
          ply + 1,
          newEnPassantTarget,
          newLastMove,
          opponent,
          true,
        )
      }
      if (score > alpha && score < beta) {
        score = -pvs(
          depth - 1,
          -beta,
          -alpha,
          ply + 1,
          newEnPassantTarget,
          newLastMove,
          opponent,
          true,
        )
      }
    }

    restore()
    if (searchStopped) return 0

    searched++
    if (isQuiet) quietsSearched++

    if (score > bestScore) {
      bestScore = score
      bestMove = move
    }
    if (score > alpha) {
      alpha = score
      flag = TT_EXACT
    }
    if (alpha >= beta) {
      flag = TT_BETA
      if (isQuiet) {
        recordKillerMove(board, move, ply)
        recordHistory(board, move, color, depth * depth)
      }
      break
    }
  }

  storeTT(hash, depth, scoreToTT(bestScore, ply), flag, bestMove)
  return bestScore
}

// ---- 根节点：迭代加深 + 渴望窗口 ----
export function iterativeDeepeningEnhanced(
  initialEpTarget: Square | null,
  lastMove: { from: Square; to: Square } | null,
  maxDepth: number,
  moveHint: AIDetailedMove | null,
  positionHistory: readonly string[],
  options: RootAlternativeOptions = {},
): RootSearchResult | null {
  nodeCounter = 0
  initRepetition(positionHistory)

  const color = searchColor
  const opponent = oppositeColor(color)
  const kRow = getKingRow(color)
  const kCol = getKingCol(color)
  const moves = generateLegalMoves(board, color, initialEpTarget, false, lastMove, kRow, kCol)
  if (moves.length === 0) return null

  const n = moves.length
  const initialScores = moves.map((m) => scoreMoveForOrdering(m, null, board, 0))
  let order = Array.from({ length: n }, (_, i) => i)
  order.sort((a, b) => initialScores[b]! - initialScores[a]!)
  if (moveHint) {
    const hintIndex = moves.findIndex(
      (m) =>
        m.fromRow === moveHint.fromRow &&
        m.fromCol === moveHint.fromCol &&
        m.toRow === moveHint.toRow &&
        m.toCol === moveHint.toCol &&
        m.special === moveHint.special &&
        m.promotion === moveHint.promotion,
    )
    if (hintIndex >= 0) order = [hintIndex, ...order.filter((i) => i !== hintIndex)]
  }

  const rootHash = searchHash
  const oldEpFile =
    initialEpTarget && canCaptureEnPassant(board, searchColor, initialEpTarget)
      ? initialEpTarget.col
      : null

  const rootMoveScores: number[] = Array.from({ length: n }, () => -INF)

  const searchSingleRootMove = (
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

    const piece = board[move.fromRow]![move.fromCol]!
    const nextEpFile =
      piece.type === 'pawn' && Math.abs(move.toRow - move.fromRow) === 2
        ? getEnPassantFileAfterDoublePush(
            board,
            { row: move.fromRow, col: move.fromCol },
            { row: move.toRow, col: move.toCol },
          )
        : null
    const hashResult = hashAfterMove(board, rootHash, move, oldEpFile, nextEpFile, savedCastling)
    setSearchHash(hashResult.hash)
    setSearchCastlingRights(hashResult.castlingRights)

    const matDelta = computeMaterialDelta(move)
    const { changes, newEnPassantTarget } = makeMove(board, move)
    updateTrackingAfterMove(move, matDelta)

    const newLastMove = {
      from: { row: move.fromRow, col: move.fromCol },
      to: { row: move.toRow, col: move.toCol },
    }

    pathHashes[0] = rootHash
    const score = -pvs(
      childDepth,
      childAlpha,
      childBeta,
      1,
      newEnPassantTarget,
      newLastMove,
      opponent,
      true,
    )

    unmakeMove(board, changes)
    setSearchHash(rootHash)
    setSearchCastlingRights(savedCastling)
    restoreTracking(savedWKR, savedWKC, savedBKR, savedBKC, savedMat)

    return score
  }

  const searchRoot = (
    depth: number,
    alpha: number,
    beta: number,
  ): { score: number; move: AIDetailedMove | null } => {
    const savedWKR = trackedWhiteKingRow
    const savedWKC = trackedWhiteKingCol
    const savedBKR = trackedBlackKingRow
    const savedBKC = trackedBlackKingCol
    const savedMat = trackedMaterial
    const savedCastling = searchCastlingRights

    pathHashes[0] = rootHash
    let best = -INF
    let bestMove: AIDetailedMove | null = null
    let a = alpha

    for (let idx = 0; idx < order.length; idx++) {
      const move = moves[order[idx]!]!
      const piece = board[move.fromRow]![move.fromCol]!
      const nextEpFile =
        piece.type === 'pawn' && Math.abs(move.toRow - move.fromRow) === 2
          ? getEnPassantFileAfterDoublePush(
              board,
              { row: move.fromRow, col: move.fromCol },
              { row: move.toRow, col: move.toCol },
            )
          : null
      const hashResult = hashAfterMove(board, rootHash, move, oldEpFile, nextEpFile, savedCastling)
      setSearchHash(hashResult.hash)
      setSearchCastlingRights(hashResult.castlingRights)

      const matDelta = computeMaterialDelta(move)
      const { changes, newEnPassantTarget } = makeMove(board, move)
      updateTrackingAfterMove(move, matDelta)

      const newLastMove = {
        from: { row: move.fromRow, col: move.fromCol },
        to: { row: move.toRow, col: move.toCol },
      }

      let score: number
      if (idx === 0) {
        score = -pvs(depth - 1, -beta, -a, 1, newEnPassantTarget, newLastMove, opponent, true)
      } else {
        score = -pvs(depth - 1, -a - 1, -a, 1, newEnPassantTarget, newLastMove, opponent, true)
        if (score > a && score < beta && !searchStopped) {
          score = -pvs(depth - 1, -beta, -a, 1, newEnPassantTarget, newLastMove, opponent, true)
        }
      }

      unmakeMove(board, changes)
      setSearchHash(rootHash)
      setSearchCastlingRights(savedCastling)
      restoreTracking(savedWKR, savedWKC, savedBKR, savedBKC, savedMat)

      if (searchStopped) break

      rootMoveScores[order[idx]!] = score
      if (score > best) best = score
      if (score > a) {
        a = score
        bestMove = move
      }
      if (a >= beta) break
    }

    return { score: best, move: bestMove }
  }

  const collectAlternatives = (
    best: AIDetailedMove,
    bestScoreVal: number,
    bestDepthVal: number,
  ): AIDetailedMove[] => {
    const margin = options.alternativeMargin ?? 0
    if (margin <= 0 || bestDepthVal <= 0) return []
    if (Math.abs(bestScoreVal) >= MATE_BOUND) return []

    const threshold = bestScoreVal - margin
    extendSearchTimeLimit(options.extraTimeMs ?? 0)

    const alternatives: AIDetailedMove[] = []
    for (let idx = 0; idx < order.length; idx++) {
      const moveIdx = order[idx]!
      const move = moves[moveIdx]!
      if (move === best) continue
      // 上界都达不到门槛的走法不可能入选，跳过验证
      if (rootMoveScores[moveIdx]! < threshold) continue
      if (checkTimeLimit()) break
      const score = searchSingleRootMove(move, bestDepthVal - 1, -threshold - 1, -threshold)
      // 超时时 pvs 返回 0（结果不可信），直接停止收集
      if (searchStopped) break
      // 必须是「零窗搜索确认达到上界」的走法（score > threshold）；
      // 静态搜索用硬 beta 回传，等于 threshold 的结果不保证真能达到门槛。
      if (score > threshold) alternatives.push(move)
    }
    return alternatives
  }

  let bestMove = moves[order[0]!]!
  let bestScore = -INF
  let bestDepth = 0

  const buildResult = (): RootSearchResult => ({
    bestMove,
    score: bestScore,
    depth: bestDepth,
    alternatives: collectAlternatives(bestMove, bestScore, bestDepth),
  })

  for (let depth = 1; depth <= maxDepth; depth++) {
    let window = 35
    let alpha = depth >= 4 ? bestScore - window : -INF
    let beta = depth >= 4 ? bestScore + window : INF
    let result: { score: number; move: AIDetailedMove | null }

    for (;;) {
      result = searchRoot(depth, alpha, beta)
      // 本轮中已确认优于窗口下界的走法可以直接采用（即使随后超时）
      if (result.move) bestMove = result.move
      if (searchStopped) return buildResult()

      if (result.score <= alpha) {
        beta = Math.floor((alpha + beta) / 2)
        alpha = window > 400 ? -INF : alpha - window
      } else if (result.score >= beta) {
        beta = window > 400 ? INF : beta + window
      } else {
        break
      }
      window *= 2
    }

    bestScore = result.score
    bestDepth = depth
    // eslint-disable-next-line no-console
    {
      const st = debugStats()
      console.log(`[bench] depth ${depth} score ${result.score} nodes ${st.nodes} limit ${st.limit} stopped ${st.stopped}`)
    }
    const bestIndex = moves.indexOf(bestMove)
    order = [bestIndex, ...order.filter((i) => i !== bestIndex)]

    if (Math.abs(bestScore) >= MATE_BOUND) {
      // 已找到（或无法避免）的将杀：搜索深度足够覆盖杀棋步数后即可停止
      const matePly = MATE_SCORE - Math.abs(bestScore)
      if (depth >= matePly + 1) break
    }
  }

  return buildResult()
}
