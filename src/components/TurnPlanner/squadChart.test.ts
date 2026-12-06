/**
 * 简轴在部队量表模式下的模型：一回合六个行动槽、泳道放进后排行动、最小宽度按六槽算。
 *
 * 关着模式的那一半行为由 rowChartModel.test.ts 原有的 155 条断言钉着 —— 这里只补
 * 「多出来的那一套」。
 */
import { describe, expect, it } from 'vitest';
import { createDefaultState } from '../../engine/turnPlanner';
import { defaultSquadActions } from '../../engine/squadPlan';
import type { FrontAction, PlannerTurn, TurnPlannerState } from '../../types';
import { buildCharSkills, buildChartModel, type ChartModel, type ChartTurnRow } from './rowChartModel';
import { derivedActionWidth, rowRootMinWidth, splitColWidth, splitMinWidth, tableMinWidth, tableWidth, type RowFormat } from './chartGeometry';

function fa(charIndex: number, action = ''): FrontAction {
  return { charIndex, action, spCost: 0, spGain: 0, odGain: 0, dr: 0 };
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

function state(turns: PlannerTurn[], overrides: Partial<TurnPlannerState> = {}): TurnPlannerState {
  return {
    ...createDefaultState(),
    characters: ['A', 'B', 'C', 'D', 'E', 'F'].map(name => ({ name, sp: 0 })) as TurnPlannerState['characters'],
    turns,
    ...overrides,
  };
}

function turnRows(model: ChartModel): ChartTurnRow[] {
  return model.rows.filter((r): r is ChartTurnRow => r.kind === 'turn');
}

describe('简轴 · 部队量表', () => {
  it('关着模式时每回合还是三个槽', () => {
    const s = state([turn('1', { frontActions: [fa(0, '普攻'), fa(1), fa(2)] })]);
    const model = buildChartModel(s, []);
    expect(model.slotCount).toBe(3);
    expect(turnRows(model)[0].slots).toHaveLength(3);
  });

  it('开着模式时每回合六个槽，后排的行动也显示出来', () => {
    const t = turn('1', { frontActions: [fa(0, '普攻'), fa(1), fa(2)], backSPGain: [3, 0, 0] });
    const squadActions = defaultSquadActions(t, state([]).characters).map((a, i) => (
      i === 4 ? { ...a, action: 'D后排放技' } : a
    ));
    const s = state([{ ...t, squadActions }], { squadTable: true });
    const model = buildChartModel(s, []);
    const row = turnRows(model)[0];
    expect(model.slotCount).toBe(6);
    expect(row.slots).toHaveLength(6);
    // 后1 是没上前三格的第一个人（D，槽位 3），它在这一行里有名字。
    expect(row.slots[3].name).toBe('D');
    expect(row.slots[4].action).toBe('D后排放技');
    expect(row.slots[5].name).toBe('F');
  });

  it('角色泳道与技能一览吃到后排行动', () => {
    const t = turn('1', { frontActions: [fa(0, '普攻'), fa(1), fa(2)] });
    const squadActions = defaultSquadActions(t, state([]).characters).map((a, i) => (
      i === 4 ? { ...a, action: 'D后排放技' } : a
    ));
    const s = state([{ ...t, squadActions }], { squadTable: true });
    const model = buildChartModel(s, []);
    // 槽位 4 的角色在后排第 2 格出手，泳道该有这一条。
    expect(model.laneByChar[4][0]).toHaveLength(1);
    const skills = buildCharSkills(model).find(r => r.charIndex === 4);
    expect(skills?.skills).toEqual(['D后排放技']);
  });

  it('最小宽度按六槽算，且六槽下行动仍然放得下', () => {
    const three = rowRootMinWidth('band', 60, 40, 3);
    const six = rowRootMinWidth('band', 60, 40, 6);
    expect(six).toBeGreaterThan(three);
    // 同一个测量值喂进去，两个槽数算出来的地板都不许把行动挤到省略号。
    expect(derivedActionWidth('band', three, 40, 3)).toBeGreaterThanOrEqual(60);
    expect(derivedActionWidth('band', six, 40, 6)).toBeGreaterThanOrEqual(60);
  });
});

describe('六槽几何', () => {
  const FORMATS: RowFormat[] = ['band', 'zebra', 'rail', 'log', 'split'];
  const AC = 96;   // 约 8 个汉字的技能名
  const NAME = 44;

  it('五种行版式在六槽下都放得下最长技能（含部队量表那条分隔）', () => {
    for (const f of FORMATS) {
      const root = rowRootMinWidth(f, AC, NAME, 6);
      expect(derivedActionWidth(f, root, NAME, 6), f).toBeGreaterThanOrEqual(AC);
    }
  });

  it('三槽那份地板不受影响（分隔只在 slotCount > 3 时计价）', () => {
    for (const f of FORMATS) {
      const root = rowRootMinWidth(f, AC, NAME, 3);
      expect(derivedActionWidth(f, root, NAME, 3), f).toBeGreaterThanOrEqual(AC);
    }
  });

  it('表格版式按「回合 + 槽数 ×(名字 + 行动) + OD」求和，六槽也一样', () => {
    // 与 chartGeometry.TABLE_FIXED 一致：回合 56 / 名字 56 / OD 64。
    expect(tableWidth(AC, 6)).toBe(56 + 64 + 6 * (56 + Math.max(100, AC + 10)));
  });

  it('表格版式与双栏切换线也按槽数放大', () => {
    expect(tableWidth(AC, 6)).toBeGreaterThan(tableWidth(AC, 3));
    expect(tableMinWidth(AC, 6)).toBeGreaterThanOrEqual(tableWidth(AC, 6));
    expect(splitMinWidth(AC, NAME, 6)).toBeGreaterThan(splitMinWidth(AC, NAME, 3));
  });

  it('双栏切换线仍然是「两列地板 + 20px 间距 + 1px 分隔」，六槽也一样', () => {
    expect(splitMinWidth(AC, NAME, 6)).toBe(2 * splitColWidth(AC, NAME, 6) + 21);
    // 一列地板在六槽下也必须装得下最长技能（否则切两列等于两边都省略号）。
    expect(derivedActionWidth('split', splitColWidth(AC, NAME, 6), NAME, 6)).toBeGreaterThanOrEqual(AC);
  });
});
