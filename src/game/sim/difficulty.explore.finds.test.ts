import { describeRuns } from './difficulty.shared.ts'

// SLZ-93: the free crate must not move the plan's band for a player who opens every hidden wall.
describeRuns('explore', [55, 75], 1)
