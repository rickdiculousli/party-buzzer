export const BOW_TURN_DEG = 65
export const BOW_GRAVITY = 980
export const BOW_MIN_SPEED = 700
export const BOW_MAX_SPEED = 1500
export const BOW_LAUNCH_Y = 20

export const bowSpeed = (tension: number, min = BOW_MIN_SPEED, max = BOW_MAX_SPEED) => min + (max - min) * tension
