/**
 * 部队量表（六人全可动）—— 两套数据之间的翻译层。
 *
 * 排轴原来只有一套形状：`frontActions` 三格 + `backSPGain` 三个数，后排是谁由
 * 「没上前三格的另外三个人」推出来。部队量表要的是六格各自可选角色、各自填技能 /
 * 消耗SP / 获得SP / OD / 破坏，这套形状塞不进 `backSPGain` 一个数。
 *
 * 所以这里给出的是两套形状之间的唯一翻译规则，别的文件不许自己写一遍：
 *
 *   - 分区：`frontActions` = 前三个格，`squadActions` = 六格全份（前 3 格就是
 *     frontActions 的镜像）。
 *   - 关模式：把六格压成一份 legacy 快照 —— 前三格进 `frontActions`（空格
 *     `charIndex < 0` 时数值清零、技能文字保留），后三格
 *     的「获得SP − 消耗SP」进 `backSPGain`（legacy 那个数本来就是净变化）。
 *     `squadActions` 不删，再打开时原样恢复。
 *   - 开模式：有 `squadActions` 就用它，没有就从 legacy 推一份（后三格的人由
 *     `backSlotChars` 决定，跟详表显示的是同一套排序）。
 *   - legacy 侧被编辑后再开模式：编辑处会清掉 `squadActions`，于是走「从 legacy
 *     推一份」，不会拿旧快照把用户刚改的东西盖掉。
 *
 * 关模式压出来的快照是有损的（后三格的技能、OD、破坏都没地方放），这正是不删
 * `squadActions` 的原因：来回切换不该丢东西，只有「关了以后又改了 legacy」才会。
 */
import type { FrontAction, PlannerTurn, SquadAction, TurnPlannerChar, TurnPlannerState } from '../types';

/**
 * 一回合里「后1、后2、后3」分别是谁：没进前三格的那三个人，按槽位号升序。
 *
 * 线上版（main）没有 local-db 那层身份序号，后排顺序就是槽位顺序；前排一个人都
 * 没填时返回空数组 —— 后三格在部队量表里是可编辑的实数据，把六个人全算成「没上
 * 前排」再取前三个，会凭空把 A/B/C 写进后三格并占住名额。
 */
function backSlotChars(turn: PlannerTurn, characters: readonly TurnPlannerChar[]): number[] {
  const front = new Set(turn.frontActions.map(a => a.charIndex).filter(i => Number.isInteger(i) && i >= 0 && i < characters.length));
  if (front.size === 0) return [];
  const out: number[] = [];
  for (let i = 0; i < characters.length; i++) if (!front.has(i)) out.push(i);
  return out;
}

export const SQUAD_SLOT_COUNT = 6;

export function emptySquadAction(): SquadAction {
  return { charIndex: -1, action: '', spCost: 0, spGain: 0, odGain: 0, dr: 0 };
}

const num = (v: unknown): number => (typeof v === 'number' && isFinite(v) ? v : 0);

/** 槽位号要么是 0..n-1，要么是 -1（空）；其余（NaN、越界、字符串）一律当空。 */
function slotIndex(v: unknown, count: number): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < count ? v : -1;
}

/**
 * 从 legacy 推一份六格：前三格照 frontActions 抄，后三格的人是 `backSlotChars`
 * 的第 n 个，SP 只带得走 legacy 的净变化（消耗算 0，全部记成获得）。
 *
 * 前排一个人都没填时后三格是空的。只填了 1–2 人时仍会把剩下的人按槽位号升序填进后三格
 * —— 这是 legacy 那张表的投影，用户看到的就是这个；他们若想把人换到前排，先在那一
 * 格选「—」即可（选人即挪人）。这是有意的，不是漏掉的分支。
 */
export function defaultSquadActions(turn: PlannerTurn, characters: readonly TurnPlannerChar[]): SquadAction[] {
  const backs = backSlotChars(turn, characters);
  const out: SquadAction[] = [];
  for (let i = 0; i < 3; i++) {
    const fa = turn.frontActions[i];
    out.push(fa
      ? { charIndex: slotIndex(fa.charIndex, characters.length), action: fa.action || '', spCost: num(fa.spCost), spGain: num(fa.spGain), odGain: num(fa.odGain), dr: num(fa.dr) }
      : emptySquadAction());
  }
  for (let i = 0; i < 3; i++) {
    out.push({
      charIndex: backs[i] ?? -1,
      action: '',
      spCost: 0,
      spGain: num(turn.backSPGain?.[i]),
      odGain: 0,
      dr: 0,
    });
  }
  return out;
}

/**
 * 这一回合实际生效的六格 —— 计算、详表、简轴都读它。
 *
 * `squadActions` 缺、长度不对、或者里面坏的条目（分享码被手改过）都退回 / 修成
 * 合法形状，而不是让下游拿 NaN 去索引 `sp[]`。
 *
 * 同一个人出现了两次时只留第一格，后面的当空：UI 里选过的人会从别的格消失（选人
 * 等于「挪过去」），引擎这一层再兜一次，免得手改过的分享码给同一个人叠两份
 * SP / OD / DR。
 */
export function squadActionsOf(turn: PlannerTurn, characters: readonly TurnPlannerChar[]): SquadAction[] {
  const raw = turn.squadActions;
  if (!Array.isArray(raw) || raw.length !== SQUAD_SLOT_COUNT) return defaultSquadActions(turn, characters);
  const seen = new Set<number>();
  return raw.map(a => {
    const ci = slotIndex(a?.charIndex, characters.length);
    const unique = ci >= 0 && seen.has(ci) ? -1 : ci;
    if (unique >= 0) seen.add(unique);
    return {
      charIndex: unique,
      action: typeof a?.action === 'string' ? a.action : '',
      spCost: num(a?.spCost),
      spGain: num(a?.spGain),
      odGain: num(a?.odGain),
      dr: num(a?.dr),
    };
  });
}

/** 六格压回 legacy 的两块字段（有损：后三格的技能/OD/破坏无处安放）。 */
export function legacyFromSquad(actions: readonly SquadAction[]): {
  frontActions: [FrontAction, FrontAction, FrontAction];
  backSPGain: [number, number, number];
} {
  const front: FrontAction[] = [];
  const backSPGain: number[] = [];
  for (let i = 0; i < 3; i++) {
    const a = actions[i] ?? emptySquadAction();
    // 空格（charIndex < 0）什么都不产生 —— 引擎在六格路径上已经这么判，legacy 那条
    // 路径没有 charIndex 守卫，所以投影这一侧必须把数清零，否则「清空这个人」之后
    // 关模式 / 老客户端仍会把残留的 SP / OD / 破坏算进去，和眼前这张表不符。
    // 技能文字留着：格子里那行字还是用户写的，只是没人执行。
    const empty = a.charIndex < 0;
    front.push({
      charIndex: a.charIndex,
      action: a.action,
      spCost: empty ? 0 : a.spCost,
      spGain: empty ? 0 : a.spGain,
      odGain: empty ? 0 : a.odGain,
      dr: empty ? 0 : a.dr,
    });
  }
  for (let i = 3; i < 6; i++) {
    const a = actions[i] ?? emptySquadAction();
    backSPGain.push(a.charIndex < 0 ? 0 : Math.round((a.spGain - a.spCost) * 1e6) / 1e6);
  }
  return {
    frontActions: front as [FrontAction, FrontAction, FrontAction],
    backSPGain: backSPGain as [number, number, number],
  };
}

/**
 * 写入六格：`squadActions` 和它压出来的 legacy 两份字段一起换。
 *
 * 开模式时改数据的路径只许走这一个函数（改格子、拖拽换序都算），于是「legacy 是
 * 六格的投影」不再是每个调用点各自记得的一件事 —— 漏掉一处的后果是分享出去或关
 * 模式之后看到另一套数，而那种 bug 在开着模式的界面上完全看不出来。
 */
export function withSquadActions(turn: PlannerTurn, actions: readonly SquadAction[]): PlannerTurn {
  const acts = actions.map(a => ({ ...a }));
  return { ...turn, squadActions: acts, ...legacyFromSquad(acts) };
}

/** 六格内换序（拖拽用）。越界或原地不动时原样返回。 */
export function moveSquadAction(actions: readonly SquadAction[], from: number, to: number): SquadAction[] {
  const acts = actions.map(a => ({ ...a }));
  if (from === to || from < 0 || to < 0 || from >= acts.length || to >= acts.length) return acts;
  const [moved] = acts.splice(from, 1);
  acts.splice(to, 0, moved);
  return acts;
}

/**
 * 换名互换：把一回合里 i / j 两个槽位的引用对调。
 *
 * 入场行把两个名字填成对方的，main 的语义是「行动跟着名字走」—— 只对调
 * `charIndex`，SP 池、行动文字都留在原槽。部队量表开着时计算只读六格，所以这里
 * 必须连 `squadActions` 一起对调，否则换完名六格里还是原来那个人，行动就算到别人
 * 头上；关模式时 `frontActions` 是被覆盖的那份，也一起搬。
 */
export function swapTurnCharIndices(turn: PlannerTurn, i: number, j: number): PlannerTurn {
  const swap = <T extends { charIndex: number }>(a: T): T =>
    (a.charIndex === j ? { ...a, charIndex: i } : a.charIndex === i ? { ...a, charIndex: j } : a);
  return {
    ...turn,
    frontActions: turn.frontActions.map(swap) as PlannerTurn['frontActions'],
    ...(turn.squadActions ? { squadActions: turn.squadActions.map(swap) } : {}),
  };
}

/** 开模式：把还没有六格的回合补成完整六格，别的什么都不动。 */
export function materializeSquadTables(state: TurnPlannerState): PlannerTurn[] {
  return state.turns.map(t => {
    if (Array.isArray(t.squadActions) && t.squadActions.length === SQUAD_SLOT_COUNT) return t;
    return { ...t, squadActions: defaultSquadActions(t, state.characters) };
  });
}

/**
 * 关模式：把六格压成 legacy 快照，`squadActions` 留着。
 *
 * 只写在真的六格存在的时候 —— 没进过部队量表的轴关一次模式不该凭空多出一堆字段，
 * 因为那会让「保存过的轴」和「没动过的轴」序列化出两种 JSON。
 */
export function dematerializeSquadTables(state: TurnPlannerState): PlannerTurn[] {
  return state.turns.map(t => {
    if (!Array.isArray(t.squadActions) || t.squadActions.length !== SQUAD_SLOT_COUNT) return t;
    return { ...t, ...legacyFromSquad(squadActionsOf(t, state.characters)) };
  });
}

/**
 * legacy 侧被编辑了：这一回合的六格快照就过期了，删掉它。
 *
 * 不删的话，用户关掉部队量表、在旧式表格里改了行动、再打开模式，看到的还是关之前
 * 那套数据 —— 他刚改的东西被一份看不见的快照盖掉。删掉以后打开模式会从 legacy
 * 重新推一份，与眼前这张表一致。
 */
export function dropSquadSnapshot(turn: PlannerTurn): PlannerTurn {
  if (!turn.squadActions) return turn;
  const next = { ...turn };
  delete next.squadActions;
  return next;
}
