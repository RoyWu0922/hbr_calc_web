import { TurnPlannerState, ComputedTurnResult, ODMode, PlannerTurn } from '../types';
import { squadActionsOf } from './squadPlan';

/**
 * Compute per-turn SP, OD, and DR.
 * OD is deducted simply during the OD turn (no 前置/后置 distinction).
 *
 * 两条互不干扰的路径：`squadTable` 开着时每回合读六格自选行动（squadActionsOf），
 * 关着时代码与引入部队量表之前一字不差 —— 老轴的数值表现必须原样保留，所以这里
 * 不是把两条路径合并成一个更通用的循环，而是并排放着。
 */
export function computeTurnPlanner(state: TurnPlannerState): ComputedTurnResult[] {
  const { odMode, characters, turns, defaultPassiveOD } = state;
  const squadTable = !!state.squadTable;
  const results: ComputedTurnResult[] = [];

  const sp: number[] = characters.map(c => c.sp);
  let odAssist = 0;
  // Assigned before every read inside the loop, so it needs no seed. `odCap` is
  // shadowed per-iteration instead of carried: it is only the capped value.
  let cumulativeDR = 0;
  let totalBossDR = 0;

  for (let ti = 0; ti < turns.length; ti++) {
    const turn = turns[ti];
    totalBossDR += turn.bossDR;

    const odLevel = getODLevel(turn.roundLabel);
    // ex打分 has 5 OD levels (cap 500/200), normal has 3 (cap 300/120)
    const maxODLevel = state.exScore ? 5 : 3;
    const odCost = odLevel ? (odMode / maxODLevel) * odLevel : 0;

    // ── SP ────────────────────────────────────────────────
    // 六格只在开模式时算一次，SP / OD / DR 三段共用，别在每段里各解析一遍。
    const squadActs = squadTable ? squadActionsOf(turn, characters) : null;
    if (squadActs) {
      for (const a of squadActs) {
        if (a.charIndex >= 0) sp[a.charIndex] = sp[a.charIndex] - a.spCost + a.spGain;
      }
    } else {
      for (const fa of turn.frontActions) {
        if (fa.charIndex >= 0 && fa.charIndex < 6) {
          sp[fa.charIndex] = sp[fa.charIndex] - fa.spCost + fa.spGain;
        }
      }
      const frontIndices = new Set(turn.frontActions.map(a => a.charIndex).filter(i => i >= 0));
      for (let i = 0; i < 6; i++) {
        if (!frontIndices.has(i)) {
          const backIdx = [0, 1, 2, 3, 4, 5].filter(j => !frontIndices.has(j)).indexOf(i);
          if (backIdx >= 0 && backIdx < 3) sp[i] += turn.backSPGain[backIdx];
        }
      }
    }

    // ── OD ──────────────────────────────────────────────────
    // 空格（charIndex < 0）不贡献 OD / 破坏，与 SP 那条规则对齐：格子里没人就没发生
    // 任何事，残留在空格的数不该进本回合。legacy 路径保持原样（它没有 charIndex 可依，
    // 而且老轴数值不许变）。
    const frontOD = squadActs
      ? squadActs.reduce((s, a) => (a.charIndex >= 0 ? s + a.odGain : s), 0)
      : turn.frontActions.reduce((s, a) => s + a.odGain, 0);
    const isOD = isODRound(turn.roundLabel);

    // OD turn (not OD内): discard overflow, then subtract cost
    if (isOD && !turn.roundLabel.includes('OD内')) {
      odAssist = Math.min(odAssist, odMode) - odCost;
    }

    // Add gains (all turns including OD内)
    const passiveBonus = ti === 0 ? defaultPassiveOD : 0;
    odAssist += frontOD + turn.jailOD + turn.passiveOD + (turn.pursuitOD ?? 0) + passiveBonus;

    // Cap. Per-iteration: the capped value is only ever read for this turn's
    // result, so a module-level variable (and its dead `= 0` seed) is not needed.
    const odCap = Math.min(odAssist, odMode);

    // ── DR ────────────────────────────────────────────────
    // Reset DR after encounter modifier row (new phase)
    if (ti > 0 && turns[ti - 1].encounterModifier !== undefined) {
      cumulativeDR = 0;
    }
    const frontDR = squadActs
      ? squadActs.reduce((s, a) => (a.charIndex >= 0 ? s + a.dr : s), 0)
      : turn.frontActions.reduce((s, a) => s + a.dr, 0);
    cumulativeDR += frontDR + (turn.passiveDR ?? 0);
    const remainingDR = totalBossDR > 0 ? Math.max(0, totalBossDR - cumulativeDR) : 0;

    results.push({
      sp: [...sp],
      odAssist: odAssist,
      odCapped: odCap,
      cumulativeDR,
      remainingDR,
    });
  }

  return results;
}

function isODRound(label: string): boolean { return label.includes('OD'); }

function getODLevel(label: string): number {
  if (label.includes('OD5')) return 5;
  if (label.includes('OD4')) return 4;
  if (label.includes('OD3')) return 3;
  if (label.includes('OD2')) return 2;
  if (label.includes('OD1')) return 1;
  return 0;
}

/**
 * 切换 OD 表现形式(% ↔ hit)时, 换算所有 OD 输入值以保留物理 OD 量。
 * 百分比形式(300/500)与 hit 形式(120/200)互转: 数值 × newMode/oldMode
 * (300%→120: ×0.4, 120→300: ×2.5)。同形式切换(如 ex 打分 300↔500 或 120↔200)
 * 只改 odMode, 不换算数值。
 *
 * 住在 engine 里是因为它挪的是轴里的每一个 OD 数值 —— 部队量表的六格也算在内，
 * 漏一处就是「换一次单位，OD 只换了一半」。UI 只负责把下拉框的值传进来。
 */
export function convertODMode(state: TurnPlannerState, oldMode: number, newMode: number): TurnPlannerState {
  if (oldMode === newMode) return state;
  const oldIsPercent = oldMode >= 300;
  const newIsPercent = newMode >= 300;
  if (oldIsPercent === newIsPercent) return { ...state, odMode: newMode as ODMode };
  // 保留物理量: 所有 OD 单位数值 × 比例 (round 到 6 位小数防重复切换累积浮点误差)
  const ratio = newMode / oldMode;
  const scale = (v: number) => Math.round(v * ratio * 1e6) / 1e6;
  return {
    ...state,
    odMode: newMode as ODMode,
    defaultPassiveOD: scale(state.defaultPassiveOD),
    turns: state.turns.map(t => ({
      ...t,
      jailOD: scale(t.jailOD),
      passiveOD: scale(t.passiveOD),
      pursuitOD: scale(t.pursuitOD),
      frontActions: t.frontActions.map(fa => ({ ...fa, odGain: scale(fa.odGain) })) as PlannerTurn['frontActions'],
      ...(t.squadActions ? { squadActions: t.squadActions.map(a => ({ ...a, odGain: scale(a.odGain) })) } : {}),
    })),
  };
}

export function createDefaultState(): TurnPlannerState {
  const emptyChar = { name: '', sp: 0 };
  const emptyFA = { charIndex: -1, action: '', spCost: 0, spGain: 0, odGain: 0, dr: 0 };
  const defaultTurns = Array.from({ length: 10 }, (_, i) => ({
    roundLabel: String(i + 1),
    turnType: 'normal' as const,
    frontActions: [emptyFA, emptyFA, emptyFA] as [typeof emptyFA, typeof emptyFA, typeof emptyFA],
    backSPGain: [0, 0, 0] as [number, number, number],
    jailOD: 0, passiveOD: 0, pursuitOD: 0, passiveDR: 0, bossDR: 0,
  }));

  return {
    odMode: 300,
    defaultPassiveOD: 0,
    showBreak: false,
    showEncounter: false,
    showPursuit: false,
    exScore: false,
    showDrag: false,
    squadTable: false,
    characters: [emptyChar, emptyChar, emptyChar, emptyChar, emptyChar, emptyChar] as TurnPlannerState['characters'],
    turns: defaultTurns,
  };
}
