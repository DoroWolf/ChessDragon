// Enhanced Evaluation（增强评估，仅高等级使用）
// 在 子力 + 位置表 的基础上增加常见的局面知识：
//   - 中局 / 残局渐变（王的位置表按剩余子力平滑过渡）
//   - 兵型：通路兵、叠兵、孤兵
//   - 双象、车占开放线 / 半开放线
//   - 子力机动性
//   - 王翼兵盾（中局）
//   - 走子方先手奖励
import type { Board, Color } from '../chess'
import { PIECE_VALUE_ARRAY, PIECE_TYPE_INDEX, COLOR_INDEX } from './types'
import { PST_BY_COLOR, PST_KING_ENDGAME } from './pieceSquareTables'

/** 开局时双方非兵子力总和（马象车后） */
const PHASE_TOTAL = 2 * (2 * 320 + 2 * 330 + 2 * 500 + 900)

const PASSED_MG = [0, 5, 10, 15, 25, 40, 60, 0]
const PASSED_EG = [0, 10, 20, 35, 60, 95, 140, 0]

const DOUBLED_MG = 12
const DOUBLED_EG = 20
const ISOLATED_MG = 12
const ISOLATED_EG = 15
const BISHOP_PAIR_MG = 30
const BISHOP_PAIR_EG = 50
const ROOK_OPEN = 22
const ROOK_SEMI_OPEN = 10
const TEMPO = 10

const KNIGHT_JUMPS: readonly (readonly [number, number])[] = [
  [2, 1],
  [2, -1],
  [-2, 1],
  [-2, -1],
  [1, 2],
  [1, -2],
  [-1, 2],
  [-1, -2],
]
const DIAGONALS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
]
const ORTHOGONALS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

// 复用的临时数组，避免每次评估分配内存
const pawnCount = [new Int8Array(8), new Int8Array(8)]
/** 白兵在每列的最大 row（最靠后的白兵）；无兵为 -1 */
const whitePawnMaxRow = new Int8Array(8)
/** 黑兵在每列的最小 row（最靠后的黑兵）；无兵为 8 */
const blackPawnMinRow = new Int8Array(8)

function slidingMobility(
  b: Board,
  row: number,
  col: number,
  color: Color,
  dirs: readonly (readonly [number, number])[],
): number {
  let count = 0
  for (let d = 0; d < dirs.length; d++) {
    const dr = dirs[d]![0]
    const dc = dirs[d]![1]
    let r = row + dr
    let c = col + dc
    while (r >= 0 && r < 8 && c >= 0 && c < 8) {
      const p = b[r]![c]
      if (p) {
        if (p.color !== color) count++
        break
      }
      count++
      r += dr
      c += dc
    }
  }
  return count
}

function knightMobility(b: Board, row: number, col: number, color: Color): number {
  let count = 0
  for (let i = 0; i < 8; i++) {
    const r = row + KNIGHT_JUMPS[i]![0]
    const c = col + KNIGHT_JUMPS[i]![1]
    if (r < 0 || r > 7 || c < 0 || c > 7) continue
    const p = b[r]![c]
    if (!p || p.color !== color) count++
  }
  return count
}

/** 王前兵盾：返回该方的中局分（白方视角为正） */
function pawnShield(b: Board, kingRow: number, kingCol: number, color: Color): number {
  const forward = color === 'white' ? -1 : 1
  const homeRow = color === 'white' ? 7 : 0
  // 王离开底线两行以上时不计算兵盾（中局中通常意味着王已暴露）
  if (Math.abs(kingRow - homeRow) > 1) return -30
  let score = 0
  for (let c = kingCol - 1; c <= kingCol + 1; c++) {
    if (c < 0 || c > 7) continue
    const r1 = kingRow + forward
    const r2 = kingRow + 2 * forward
    const p1 = r1 >= 0 && r1 < 8 ? b[r1]![c] : null
    const p2 = r2 >= 0 && r2 < 8 ? b[r2]![c] : null
    if (p1 && p1.type === 'pawn' && p1.color === color) score += 12
    else if (p2 && p2.type === 'pawn' && p2.color === color) score += 6
    else score -= 15
  }
  return score
}

/**
 * 完整的增强评估（子力 + 渐变位置表 + 局面知识），返回 perspective 方视角的分数。
 */
export function evaluateEnhanced(b: Board, perspective: Color): number {
  for (let f = 0; f < 8; f++) {
    pawnCount[0]![f] = 0
    pawnCount[1]![f] = 0
    whitePawnMaxRow[f] = -1
    blackPawnMinRow[f] = 8
  }

  let nonPawnMaterial = 0
  let whiteBishops = 0
  let blackBishops = 0
  let wkRow = 7
  let wkCol = 4
  let bkRow = 0
  let bkCol = 4

  // 第一遍：兵的分布、子力阶段、王的位置
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const p = b[row]![col]
      if (!p) continue
      switch (p.type) {
        case 'pawn':
          if (p.color === 'white') {
            pawnCount[0]![col]!++
            if (row > whitePawnMaxRow[col]!) whitePawnMaxRow[col] = row
          } else {
            pawnCount[1]![col]!++
            if (row < blackPawnMinRow[col]!) blackPawnMinRow[col] = row
          }
          break
        case 'king':
          if (p.color === 'white') {
            wkRow = row
            wkCol = col
          } else {
            bkRow = row
            bkCol = col
          }
          break
        default:
          nonPawnMaterial += PIECE_VALUE_ARRAY[PIECE_TYPE_INDEX[p.type]!]!
          if (p.type === 'bishop') {
            if (p.color === 'white') whiteBishops++
            else blackBishops++
          }
      }
    }
  }

  const mg = Math.min(1, nonPawnMaterial / PHASE_TOTAL)
  const eg = 1 - mg

  let mgScore = 0
  let egScore = 0
  let shared = 0 // 与阶段无关的部分

  const kingIdx = PIECE_TYPE_INDEX['king']!

  // 第二遍：子力、位置表、兵型、机动性
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const p = b[row]![col]
      if (!p) continue
      const isWhite = p.color === 'white'
      const sign = isWhite ? 1 : -1
      const cIdx = COLOR_INDEX[p.color]!
      const ptIdx = PIECE_TYPE_INDEX[p.type]!

      if (p.type === 'king') {
        mgScore += sign * PST_BY_COLOR[kingIdx]![cIdx]![row]![col]!
        egScore += sign * PST_BY_COLOR[PST_KING_ENDGAME]![cIdx]![row]![col]!
        continue
      }

      shared += sign * (PIECE_VALUE_ARRAY[ptIdx]! + PST_BY_COLOR[ptIdx]![cIdx]![row]![col]!)

      switch (p.type) {
        case 'pawn': {
          const own = pawnCount[cIdx]!
          const left = col > 0 ? own[col - 1]! : 0
          const right = col < 7 ? own[col + 1]! : 0
          if (left === 0 && right === 0) {
            mgScore -= sign * ISOLATED_MG
            egScore -= sign * ISOLATED_EG
          }

          let passed = true
          for (let c = col - 1; c <= col + 1 && passed; c++) {
            if (c < 0 || c > 7) continue
            if (isWhite ? blackPawnMinRow[c]! < row : whitePawnMaxRow[c]! > row) passed = false
          }
          if (passed) {
            const steps = isWhite ? 6 - row : row - 1
            const idx = Math.max(0, Math.min(7, steps))
            mgScore += sign * PASSED_MG[idx]!
            egScore += sign * PASSED_EG[idx]!
          }
          break
        }
        case 'knight': {
          const m = knightMobility(b, row, col, p.color)
          mgScore += sign * (m - 4) * 4
          egScore += sign * (m - 4) * 4
          break
        }
        case 'bishop': {
          const m = slidingMobility(b, row, col, p.color, DIAGONALS)
          mgScore += sign * (m - 6) * 4
          egScore += sign * (m - 6) * 5
          break
        }
        case 'rook': {
          const m = slidingMobility(b, row, col, p.color, ORTHOGONALS)
          mgScore += sign * (m - 7) * 2
          egScore += sign * (m - 7) * 4
          const ownPawns = pawnCount[cIdx]![col]!
          const enemyPawns = pawnCount[1 - cIdx]![col]!
          if (ownPawns === 0) {
            shared += sign * (enemyPawns === 0 ? ROOK_OPEN : ROOK_SEMI_OPEN)
          }
          break
        }
        case 'queen': {
          const m =
            slidingMobility(b, row, col, p.color, DIAGONALS) +
            slidingMobility(b, row, col, p.color, ORTHOGONALS)
          mgScore += sign * (m - 13)
          egScore += sign * (m - 13) * 2
          break
        }
      }
    }
  }

  // 叠兵
  for (let f = 0; f < 8; f++) {
    const w = pawnCount[0]![f]!
    const bl = pawnCount[1]![f]!
    if (w > 1) {
      mgScore -= (w - 1) * DOUBLED_MG
      egScore -= (w - 1) * DOUBLED_EG
    }
    if (bl > 1) {
      mgScore += (bl - 1) * DOUBLED_MG
      egScore += (bl - 1) * DOUBLED_EG
    }
  }

  // 双象
  if (whiteBishops >= 2) {
    mgScore += BISHOP_PAIR_MG
    egScore += BISHOP_PAIR_EG
  }
  if (blackBishops >= 2) {
    mgScore -= BISHOP_PAIR_MG
    egScore -= BISHOP_PAIR_EG
  }

  // 王的兵盾（仅中局有意义）
  mgScore += pawnShield(b, wkRow, wkCol, 'white')
  mgScore -= pawnShield(b, bkRow, bkCol, 'black')

  const whiteScore = shared + mg * mgScore + eg * egScore
  const score = Math.round(perspective === 'white' ? whiteScore : -whiteScore)
  return score + TEMPO
}
