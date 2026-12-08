// 统一管理 src/assets 中贴图和音效的资源路径
// 使用 new URL() 确保 Vite 在构建时正确处理资源哈希和路径

// ---------- 棋盘 ----------
export const boardWhite = new URL('./texture/board/board_white.png', import.meta.url).href
export const boardGray = new URL('./texture/board/board_gray.png', import.meta.url).href
export const boardBlack = new URL('./texture/board/board_black.png', import.meta.url).href
export const boardMoveHover = new URL('./texture/board/board_move_hover.png', import.meta.url).href
export const boardMoveCapture = new URL('./texture/board/board_move_capture.png', import.meta.url).href
export const boardMoveHighlighted = new URL('./texture/board/board_move_highlighted.png', import.meta.url).href
export const boardMovePlaceable = new URL('./texture/board/board_move_placeable.png', import.meta.url).href
export const boardPremoveHover = new URL('./texture/board/board_premove_hover.png', import.meta.url).href
export const boardPremoveCapture = new URL('./texture/board/board_premove_capture.png', import.meta.url).href
export const boardPremoveHighlighted = new URL('./texture/board/board_premove_highlighted.png', import.meta.url).href
export const boardPremovePlaceable = new URL('./texture/board/board_premove_placeable.png', import.meta.url).href
export const boardMoveCastling = new URL('./texture/board/board_move_castling.png', import.meta.url).href
export const boardPremoveCastling = new URL('./texture/board/board_premove_castling.png', import.meta.url).href
export const boardMovePromote = new URL('./texture/board/board_move_promote.png', import.meta.url).href
export const boardPremovePromote = new URL('./texture/board/board_premove_promote.png', import.meta.url).href
export const titleImg = new URL('./texture/title.png', import.meta.url).href

// ---------- 棋子 ----------
export function pieceImg(type: string, color: string): string {
  return new URL(`./texture/pieces/${type}_${color}.png`, import.meta.url).href
}

// 教程挑战用的金币：与棋子放在同一目录，作为一枚棋子渲染在棋盘上
export const pieceCoin = new URL('./texture/pieces/coin.png', import.meta.url).href

// ---------- 图标 SVGs ----------
export const iconClassic = new URL('./icon/classic.svg', import.meta.url).href
export const iconChess960 = new URL('./icon/chess960.svg', import.meta.url).href
export const iconCustom = new URL('./icon/custom.svg', import.meta.url).href

// ---------- 执棋方图标 ----------
export const kingBlackIcon = new URL('./texture/icon/king_black_icon.png', import.meta.url).href
export const kingRandomIcon = new URL('./texture/icon/king_random_icon.png', import.meta.url).href
export const kingWhiteIcon = new URL('./texture/icon/king_white_icon.png', import.meta.url).href

// ---------- 升变 ----------
export function pieceIconImg(type: string, color: string): string {
  return new URL(`./texture/icon/${type}_${color}_icon.png`, import.meta.url).href
}

export function promotionImg(piece: string, color: string): string {
  return pieceIconImg(piece, color)
}

// ---------- 音效 ----------
export const soundMove = new URL('./sound/Move.ogg', import.meta.url).href
export const soundCapture = new URL('./sound/Capture.ogg', import.meta.url).href
export const soundCheck = new URL('./sound/Check.ogg', import.meta.url).href
export const soundVictory = new URL('./sound/Victory.ogg', import.meta.url).href
export const soundDefeat = new URL('./sound/Defeat.ogg', import.meta.url).href
export const soundDraw = new URL('./sound/Draw.ogg', import.meta.url).href
export const soundLowTime = new URL('./sound/LowTime.ogg', import.meta.url).href
