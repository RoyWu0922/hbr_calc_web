/**
 * 部队量表（六人全可动）：两套数据之间的翻译 + 引擎的计算路径。
 *
 * 这张表要保证三件事：
 *   1. 关着模式时，引擎算出来的值与引入这个功能之前一模一样（legacy 路径没动）；
 *   2. 开着模式时，六个格子的 SP / OD / 破坏都算进本回合，前三格与 legacy 等价；
 *   3. 来回开关不丢数据 —— legacy 压出来的快照是有损的，所以六格要留着。
 */
import { describe, expect, it } from 'vitest';
import { computeTurnPlanner, convertODMode, createDefaultState } from './turnPlanner';
import {
  SQUAD_SLOT_COUNT, defaultSquadActions, dematerializeSquadTables, dropSquadSnapshot,
  legacyFromSquad, materializeSquadTables, moveSquadAction, squadActionsOf, swapTurnCharIndices, withSquadActions, emptySquadAction,
} from './squadPlan';
import type { FrontAction, PlannerTurn, SquadAction, TurnPlannerState } from '../types';

// ─── Fixtures ─────────────────────────────────────────────────

function fa(charIndex: number, action = '', extra: Partial<FrontAction> = {}): FrontAction {
  return { charIndex, action, spCost: 0, spGain: 0, odGain: 0, dr: 0, ...extra };
}

function squad(charIndex: number, action = '', extra: Partial<SquadAction> = {}): SquadAction {
  return { charIndex, action, spCost: 0, spGain: 0, odGain: 0, dr: 0, ...extra };
}

function turn(roundLabel: string, opts: Partial<PlannerTurn> = {}): PlannerTurn {
  return {
    roundLabel,
    turnType: 'normal',
    frontActions: [fa(-1), fa(-1), fa(-1)],
    backSPGain: [0, 0, 0],
    jailOD: 0,
    passiveOD: 0,
    pursuitOD: 0,
    passiveDR: 0,
    bossDR: 0,
    ...opts,
  };
}

function chars(names: string[], sp = 0): TurnPlannerState['characters'] {
  return names.map(name => ({ name, sp })) as TurnPlannerState['characters'];
}

function state(turns: PlannerTurn[], overrides: Partial<TurnPlannerState> = {}): TurnPlannerState {
  return {
    ...createDefaultState(),
    characters: chars(['A', 'B', 'C', 'D', 'E', 'F']) as TurnPlannerState['characters'],
    turns,
    ...overrides,
  };
}

// ─── 从 legacy 推六格 ─────────────────────────────────────────

describe('defaultSquadActions', () => {
  const characters = chars(['A', 'B', 'C', 'D', 'E', 'F']);

  it('前三格照抄 frontActions，后三格吃 backSPGain 的净变化', () => {
    const t = turn('1', {
      frontActions: [fa(0, '普攻', { spCost: 3, spGain: 1, odGain: 0.5, dr: 2 }), fa(1, '大招'), fa(2)],
      backSPGain: [4, 0, 1.5],
    });
    const acts = defaultSquadActions(t, characters);
    expect(acts).toHaveLength(SQUAD_SLOT_COUNT);
    expect(acts[0]).toEqual({ charIndex: 0, action: '普攻', spCost: 3, spGain: 1, odGain: 0.5, dr: 2 });
    // 没上前三格的是 D/E/F，按身份序号排就是 3/4/5。
    expect(acts.slice(3).map(a => a.charIndex)).toEqual([3, 4, 5]);
    // legacy 的一个数是净变化，推过来只能全记成获得（消耗算 0）。
    expect(acts.slice(3).map(a => [a.spCost, a.spGain])).toEqual([[0, 4], [0, 0], [0, 1.5]]);
  });

  // 线上版没有身份序号：后三格按槽位号升序，这条不适用。

});

describe('squadActionsOf', () => {
  const characters = chars(['A', 'B', 'C', 'D', 'E', 'F']);

  it('长度不对就退回从 legacy 推的一份', () => {
    const t = turn('1', { frontActions: [fa(0), fa(1), fa(2)], squadActions: [squad(0)] });
    expect(squadActionsOf(t, characters)).toHaveLength(SQUAD_SLOT_COUNT);
  });

  it('坏条目被修成合法形状，NaN 槽位当空', () => {
    const junk = [{ charIndex: NaN, action: 7, spCost: 'x' }, ...Array.from({ length: 5 }, () => emptySquadAction())];
    const acts = squadActionsOf(turn('1', { squadActions: junk as unknown as SquadAction[] }), characters);
    expect(acts[0]).toEqual({ charIndex: -1, action: '', spCost: 0, spGain: 0, odGain: 0, dr: 0 });
  });
});

// ─── 压回 legacy ─────────────────────────────────────────────

describe('legacyFromSquad', () => {
  it('前三格原样回去，后三格压成净 SP', () => {
    const acts = [
      squad(0, 'A技', { spCost: 2, spGain: 5, odGain: 1, dr: 3 }),
      squad(1, 'B技'), squad(2),
      squad(3, 'D技', { spCost: 4, spGain: 1 }), squad(4, '', { spGain: 2.5 }), squad(5),
    ];
    const { frontActions, backSPGain } = legacyFromSquad(acts);
    expect(frontActions[0]).toEqual({ charIndex: 0, action: 'A技', spCost: 2, spGain: 5, odGain: 1, dr: 3 });
    expect(backSPGain).toEqual([-3, 2.5, 0]);
  });
});

describe('materialize / dematerialize', () => {
  const characters = chars(['A', 'B', 'C', 'D', 'E', 'F']);

  it('关模式只压有六格的那些回合，没进过部队量表的轴不多出字段', () => {
    const plain = state([turn('1', { frontActions: [fa(0, 'x'), fa(1), fa(2)] })]);
    const off = dematerializeSquadTables(plain);
    expect(off[0]).not.toHaveProperty('squadActions');
    expect(off[0].frontActions[0].action).toBe('x');
  });

  it('开→改→关→开：六格原样回来', () => {
    const base = state([turn('1', { frontActions: [fa(0, '普攻'), fa(1), fa(2)], backSPGain: [2, 0, 0] })]);
    const on = { ...base, squadTable: true, turns: materializeSquadTables(base) };
    // 用户在后排格子里填了技能、OD、破坏 —— 这些在 legacy 里没有地方放。
    const edited = on.turns.map(t => ({
      ...t,
      squadActions: squadActionsOf(t, characters).map((a, i) => (i === 4 ? { ...a, action: 'D技', odGain: 1.5, dr: 4 } : a)),
    }));
    const off = { ...on, squadTable: false, turns: dematerializeSquadTables({ ...on, turns: edited }) };
    // legacy 侧只留得下净 SP。
    expect(off.turns[0].backSPGain).toEqual([2, 0, 0]);
    expect(off.turns[0].squadActions?.[4]).toMatchObject({ action: 'D技', odGain: 1.5, dr: 4 });
    // 再开回来：六格还是那份，没有被 legacy 快照顶掉。
    expect(dropSquadSnapshot(off.turns[0]).squadActions).toBeUndefined();
    expect(squadActionsOf(off.turns[0], characters)[4].action).toBe('D技');
  });
});

// ─── 引擎 ────────────────────────────────────────────────────

describe('computeTurnPlanner · 部队量表', () => {
  const characters = chars(['A', 'B', 'C', 'D', 'E', 'F'], 10);

  it('关着模式时与没有这个字段完全一致', () => {
    const t = turn('1', {
      frontActions: [fa(0, '', { spCost: 2, spGain: 5, odGain: 1, dr: 3 }), fa(1), fa(2)],
      backSPGain: [1, 2, 3],
      jailOD: 0.5,
      passiveDR: 1,
      bossDR: 10,
    });
    const legacy = computeTurnPlanner(state([t], { characters, turns: [t] }));
    const explicitOff = computeTurnPlanner(state([t], { characters, turns: [t], squadTable: false }));
    expect(explicitOff).toEqual(legacy);
  });

  it('六个格子的 SP / OD / 破坏都算进这一回合', () => {
    const t = turn('1', {
      frontActions: [fa(0), fa(1), fa(2)],
      squadActions: [
        squad(0, '', { spCost: 3, spGain: 1, odGain: 1, dr: 2 }),
        squad(1),
        squad(2),
        squad(3, 'D技', { spCost: 5, spGain: 2, odGain: 0.5, dr: 4 }),
        squad(4, '', { spGain: 6 }),
        squad(5),
      ],
      bossDR: 20,
    });
    const [r] = computeTurnPlanner(state([t], { characters, turns: [t], squadTable: true }));
    // A: 10 - 3 + 1 = 8；D: 10 - 5 + 2 = 7；E: 10 + 6 = 16（legacy 走后排变化 SP 时
    // 这三个数没有 OD / 破坏 可填）。
    expect(r.sp).toEqual([8, 10, 10, 7, 16, 10]);
    expect(r.odAssist).toBeCloseTo(1.5, 10);
    expect(r.cumulativeDR).toBe(6);
    expect(r.remainingDR).toBe(14);
  });

  it('六格填成 legacy 的样子时数值与 legacy 一致', () => {
    const legacyTurn = turn('1', {
      frontActions: [fa(0, '普攻', { spCost: 2, spGain: 1, odGain: 0.5, dr: 1 }), fa(1), fa(2)],
      backSPGain: [2, 0, 1],
      bossDR: 10,
    });
    const squadTurn = { ...legacyTurn, squadActions: defaultSquadActions(legacyTurn, characters) };
    const a = computeTurnPlanner(state([legacyTurn], { characters, turns: [legacyTurn] }));
    const b = computeTurnPlanner(state([squadTurn], { characters, turns: [squadTurn], squadTable: true }));
    expect(b).toEqual(a);
  });
});

describe('convertODMode · 六格', () => {
  it('百分比 ↔ hit 换算同时落在六格上，不只是 frontActions', () => {
    const t = turn('1', {
      frontActions: [fa(0, '', { odGain: 10 }), fa(1), fa(2)],
      squadActions: [
        squad(0, '', { odGain: 10 }), squad(1), squad(2),
        squad(3, '', { odGain: 4 }), squad(4), squad(5),
      ],
    });
    const s = state([t], { squadTable: true });
    // 300% → 120 hit 是 ×0.4。
    const next = convertODMode(s, 300, 120);
    expect(next.turns[0].squadActions![0].odGain).toBe(4);
    expect(next.turns[0].squadActions![3].odGain).toBe(1.6);
    expect(next.turns[0].frontActions[0].odGain).toBe(4);
  });

  it('同形式（300 ↔ 500）只改 odMode，不动任何数值', () => {
    const t = turn('1', { squadActions: [squad(0, '', { odGain: 3 }), ...Array.from({ length: 5 }, () => emptySquadAction())] });
    const s = state([t], { squadTable: true });
    const next = convertODMode(s, 300, 500);
    expect(next.odMode).toBe(500);
    expect(next.turns[0].squadActions![0].odGain).toBe(3);
  });
});

describe('squadActionsOf · 同一个人不许重复', () => {
  it('手改过的分享码里同一人坐两格，只留第一格，后面的当空', () => {
    const charsSix = chars(['A', 'B', 'C', 'D', 'E', 'F']);
    const t = turn('1', {
      squadActions: [squad(0, ''), squad(0, '', { spGain: 5 }), squad(2), squad(3), squad(4), squad(5)],
    });
    const acts = squadActionsOf(t, charsSix);
    expect(acts[0].charIndex).toBe(0);
    expect(acts[1].charIndex).toBe(-1);
    // 那一格的 SP 跟着空位一起不算了：引擎只认 charIndex >= 0。
    const charsWithSp = chars(['A', 'B', 'C', 'D', 'E', 'F'], 10);
    const r = computeTurnPlanner({ ...createDefaultState(), characters: charsWithSp, turns: [{ ...t, squadActions: acts }], squadTable: true })[0];
    expect(r.sp[0]).toBe(10);
  });
});

describe('空格不产生任何东西', () => {
  const characters = chars(['A', 'B', 'C', 'D', 'E', 'F'], 10);

  it('defaultSquadActions：前排全空时后三格是 -1，不是 A/B/C', () => {
    const acts = defaultSquadActions(turn('1'), characters);
    expect(acts.map(a => a.charIndex)).toEqual([-1, -1, -1, -1, -1, -1]);
  });

  it('空格上残留的 OD / 破坏不计入本回合', () => {
    const t = turn('1', {
      squadActions: [
        squad(0, '', { odGain: 1, dr: 2 }),
        squad(-1, '残留', { odGain: 5, dr: 7, spGain: 3 }),
        squad(2), squad(3), squad(4), squad(5),
      ],
      bossDR: 10,
    });
    const [r] = computeTurnPlanner(state([t], { characters, turns: [t], squadTable: true }));
    expect(r.odAssist).toBeCloseTo(1, 10);
    expect(r.cumulativeDR).toBe(2);
  });

  it('legacyFromSquad：空格的后排净 SP 记 0，不顺着 backSPGain 漏出去', () => {
    const acts = [squad(0), squad(1), squad(2), squad(-1, '', { spGain: 9 }), squad(4, '', { spGain: 2 }), squad(5)];
    expect(legacyFromSquad(acts).backSPGain).toEqual([0, 2, 0]);
  });

  it('重复人被清空的那格，OD / 破坏也不进本回合', () => {
    const t = turn('1', {
      squadActions: [
        squad(0, '', { odGain: 1, dr: 1 }),
        squad(0, '', { odGain: 4, dr: 4 }),
        squad(2), squad(3), squad(4), squad(5),
      ],
      bossDR: 10,
    });
    const [r] = computeTurnPlanner(state([t], { characters, turns: [t], squadTable: true }));
    expect(r.odAssist).toBeCloseTo(1, 10);
    expect(r.cumulativeDR).toBe(1);
  });
});

describe('withSquadActions / moveSquadAction', () => {
  it('写入六格时 legacy 两份字段一起换，前排空格清零、后三格净 SP 跟上', () => {
    const t = turn('1', { frontActions: [fa(0, '旧'), fa(1), fa(2)], backSPGain: [0, 0, 0] });
    const acts = [
      squad(0, '普攻', { spCost: 2, spGain: 5, odGain: 1, dr: 3 }),
      squad(-1, '被清空的人', { spCost: 4, spGain: 9, odGain: 2, dr: 6 }),
      squad(2),
      squad(3, '', { spGain: 3 }), squad(4), squad(5),
    ];
    const next = withSquadActions(t, acts);
    // 有人的格子：数值原样带过去（别顺手把每个人的数也清零）。
    expect(next.frontActions[0]).toMatchObject({ charIndex: 0, action: '普攻', spCost: 2, spGain: 5, odGain: 1, dr: 3 });
    // 空格上残留的数不进投影，技能文字留着。
    expect(next.frontActions[1]).toMatchObject({ charIndex: -1, action: '被清空的人', spCost: 0, spGain: 0, odGain: 0, dr: 0 });
    expect(next.backSPGain).toEqual([3, 0, 0]);
  });

  it('拖拽换序只换位置、不改数值；把带 SP 的格子拖出后三格，backSPGain 跟着归零', () => {
    // 先有一份非零投影：格 4 在后排，净 SP 4。
    const acts = [squad(0, 'a'), squad(1, 'b'), squad(2, 'c'), squad(3, '', { spGain: 4 }), squad(4), squad(5)];
    const before = withSquadActions(turn('1', { frontActions: [fa(0), fa(1), fa(2)] }), acts);
    expect(before.backSPGain).toEqual([4, 0, 0]);

    // 把格 4 拖到第 1 位（后三格 → 前排），数值跟着格子走。
    const moved = moveSquadAction(acts, 3, 0);
    expect(moved.map(a => a.charIndex)).toEqual([3, 0, 1, 2, 4, 5]);
    expect(moved[0].spGain).toBe(4);

    // 从那份非零投影出发重写：忘了写 backSPGain 会留住 [4, 0, 0]，这条就红。
    const after = withSquadActions(before, moved);
    expect(after.backSPGain).toEqual([0, 0, 0]);

    // 反方向：前排带 SP 的格子挪进后三格，净 SP 出现。
    const frontSp = [squad(0, 'a', { spGain: 6 }), squad(1), squad(2), squad(3), squad(4), squad(5)];
    const back = moveSquadAction(frontSp, 0, 5);
    expect(withSquadActions(before, back).backSPGain).toEqual([0, 0, 6]);

    expect(moveSquadAction(acts, 2, 2).map(a => a.charIndex)).toEqual(acts.map(a => a.charIndex));
    expect(moveSquadAction(acts, -1, 9).map(a => a.charIndex)).toEqual(acts.map(a => a.charIndex));
  });
});

describe('swapTurnCharIndices（入场行换名互换）', () => {
  it('前三个格与六格的 charIndex 一起对调，SP 仍记在原来的那个人身上', () => {
    const characters = chars(['A', 'B', 'C', 'D', 'E', 'F'], 10);
    const t = turn('1', {
      frontActions: [fa(0, 'A技', { spCost: 1 }), fa(1), fa(2)],
      squadActions: [
        squad(0, 'A技', { spCost: 1 }), squad(1), squad(2),
        squad(3, 'D技', { spGain: 4 }), squad(4), squad(5),
      ],
    });
    const swapped = swapTurnCharIndices(t, 0, 2);
    expect(swapped.frontActions.map(a => a.charIndex)).toEqual([2, 1, 0]);
    expect(swapped.squadActions!.map(a => a.charIndex)).toEqual([2, 1, 0, 3, 4, 5]);

    // 名字也换过之后，行动仍跟着名字：槽 0 现在叫 C 但 charIndex 变了 → 计算落到
    // 原来的槽。这里只验证「引用对调后 SP 记到对调后的槽」。
    const next = chars(['C', 'B', 'A', 'D', 'E', 'F'], 10);
    const [r] = computeTurnPlanner({ ...createDefaultState(), characters: next, turns: [swapped], squadTable: true });
    expect(r.sp[2]).toBe(9);   // A 的消耗落在槽 2（现在叫 A）
    expect(r.sp[0]).toBe(10);
  });
});
