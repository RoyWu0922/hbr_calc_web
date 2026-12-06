// ─── Damage Model ───────────────────────────────────────────
export interface SkillInput {
  sp: number;
  spTarget?: 'single' | 'group'; // SP模型目标：单体/群体（缺省=单体）
  spDiffOverride?: number | null; // SP模型下手填基础差值（null/缺省=自动按 105+3sp 计算）
  skillLevel: number;
  deviation: number; // 偏向
  token: number;
  special: number; // 特殊 (奏=1.25, 吹雪dp...)
  orb: number; // 宝珠
  maxPower: number; // 1级最大威力
  baseDiff: number; // 基础差值
  whiteBonus: number; // 白值加成
  currentWeighted: number; // 当前加权
  enemyAttr: number; // 敌方属性
  isCrit: boolean; // 暴击
  weaponWeak: number; // 武器弱点
  elementWeak: number; // 属性弱点
  hitCount: number; // 技能hit数
}

export interface Stats {
  str: number;  // 力
  spr: number;  // 灵
  int: number;  // 智
  luk: number;  // 运
}

export interface BuffSkill {
  name: string;
  maxPower: number;   // from LOOKUP
  border: number;      // from LOOKUP
  orb: number;
  currentAttr: number;
  moraleFighting: number; // 士气/斗志
  skillLevel: number;
  passive: number; // 被动 multiplier
  layers: number;
}

export interface DebuffSkill {
  name: string;
  maxPower: number;
  minPower: number;
  border: number;
  orb: number;
  currentAttr: number;
  moraleDebuffs: number; // 灵符/灾厄/黑客/士气/斗志
  skillLevel: number;
  passive: number;
  layers: number;
}

export interface WeaknessSkill {
  name: string;
  maxPower: number;
  minPower: number;
  border: number;
  orb: number;
  currentAttr: number;
  moraleDebuffs: number;
  skillLevel: number;
  passive: number;
  layers: number;
}

export interface BonusEntry {
  name: string;
  value: number;
}

export interface Equipment {
  ring: boolean;       // 戒指 +10
  hpEarring: boolean;  // HP耳环
  silverNecklace: boolean; // 银冰项链 +10
}

export interface BonusArea {
  passiveAtkEntries: BonusEntry[];   // 被动加攻区 逐个条目
  passiveDefEntries: BonusEntry[];   // 被动减防区 逐个条目
  critDmgBase: number;  // 爆伤基础 (通常是1)
  critDmgBonus: number; // 暴击额外 (通常是0.5)
  critDmgExtraEntries: BonusEntry[]; // 爆伤区额外条目
}

export interface ODParams {
  origHit: number;      // 原始hit
  addHit: number;       // 附加hit
  fixedOD: number;      // 固定od%
  earringCoeff: number; // 耳环系数
}

export interface BreakParams {
  skillDR: number;      // 技能破坏倍率 (DR)
  enemyDR: number;      // 敌人DR
  origHits: number;     // 技能原始Hit数
  earring: number;      // 破坏耳环 0/1
  necklace: number;     // 银冰项链 0/1
  otherDR: number;      // 其他破坏率增量
  superChain: number;   // 特大连击 50%
  bigChain: number;     // 大连击 25%
  midChain: number;     // 中连击 12%
  smallChain: number;   // 小连击 6%
  maxDR: number | undefined; // 敌人最大破坏率
  initDR: number | undefined; // 敌人初始破坏率
  dists: number[];      // 每本体hit的伤害分布 (长度=origHits)
}

// ─── Break Calculation Result ───────────────────────────────
export interface BreakHitDetail {
  hit: number;
  type: '本体' | '连击' | '无效';
  mult: number;
  drInc: number;
  cumDR: number;
  dmg: number;          // cumulative DR × mult
}

export interface BreakResult {
  theoreticalDRInc: number;    // 理论DR增量 (不含enemyDR, 无上限)
  theoreticalBreakInc: number; // 理论破坏率增量 (含enemyDR, 无上限)
  actualFinalDR: number;       // 实际最终破坏率 (含上限)
  averageDR: number;           // 平均破坏率 = SUM(cumDR×mult) / (1+ΣchainMult)
  weightedBreak: number;       // 加权破坏 = SUM(cumDR×mult)
  drMultiplier: number;        // DR乘数 (1+耳环+项链+其他)
  earringBonus: number;        // 耳环加成
  totalHits: number;
  totalChainMult: number;      // Σ(chainTypeCount × chainMult)
  hitDetails: BreakHitDetail[];
}

export interface ScoreParams {
  difficulty: number;
  turns: number;
  hasShield: boolean;
  damageCoeff: number; // 伤害系数 (0.018 for weighted, 0.18 for final)
  thresholdOverride?: number; // 阈值 override
  modifier: number; // 词条
  baseScoreOverride?: number;
  targets: number; // 目标数，默认1
  exScore?: boolean; // ex打分：回合系数改用 ex 公式，无盾分
}

// ─── 多体（Multi-Body）───────────────────────────────────
export interface MultiBodyBody {
  buffs: BuffSkill[];         // 该体自己的主动加攻技能
  debuffs: DebuffSkill[];     // 该体自己的主动减防技能
  weaknesses: WeaknessSkill[]; // 该体自己的弱点加深技能
}

export interface MultiBodyConfig {
  enabled: boolean;
  bodies: MultiBodyBody[];
}

// ─── Turn Planner ───────────────────────────────────────────
export interface TurnPlannerChar {
  name: string;
  sp: number;           // 当前SP（随回合推进而更新，存在idb里）
  /**
   * 身份序号（0-5）：不随槽位走的那个「是谁」。
   *
   * 入场行换名互换时它跟着名字走，后1-后3 的排序、角色配色、技能一览的键都按它
   * 取，所以换名只改入场行，下面一行都不动。老轴没有这个字段，读取时由
   * ensureCharIds 按槽位号补齐，行为与改动前一致。见 charIdentity.ts。
   */
  id?: number;
}

export interface FrontAction {
  charIndex: number;    // 0-5, which character is acting
  action: string;       // action label (e.g. "增强", "大招")
  spCost: number;
  spGain: number;
  odGain: number;
  dr: number;
}

/**
 * 部队量表模式下的一个行动格。
 *
 * 与 FrontAction 同样的字段，区别只有一个：charIndex 由用户自己选，六格里坐谁都行，
 * 不像 frontActions 那样固定前三格。仅当 TurnPlannerState.squadTable 为真时生效；
 * 关掉模式后这些格原样留在 turns[].squadActions 里（不删），所以再打开能完整恢复。
 */
export interface SquadAction {
  charIndex: number;
  action: string;
  spCost: number;
  spGain: number;
  odGain: number;
  dr: number;
}

export type TurnType = 'normal' | 'extra';
export type ODMode = 120 | 300;

export interface PlannerTurn {
  roundLabel: string;               // "1", "2", "前置OD1", "后置OD2", "追加" etc.
  turnType: TurnType;
  frontActions: [FrontAction, FrontAction, FrontAction];
  backSPGain: [number, number, number];
  jailOD: number;        // 牢房 (column W in TL.xlsx)
  passiveOD: number;     // 被动OD (column X)
  pursuitOD: number;     // 追击OD (default 0)
  passiveDR: number;     // 被动破坏率 (default 0)
  bossDR: number;        // BOSS DR this turn (column AB)
  encounterModifier?: string; // 遭遇战词条文本（空=普通行，有值=词条行）
  /**
   * 部队量表（六人全可动）的行动格，长度 6，与 frontActions/backSPGain 并存。
   *
   * 模式关着时字段也留着，回开时原样恢复；模式开着时它是唯一的计算来源。
   * 关模式会把它压成一份 legacy 快照（前三格进 frontActions，后三格净SP进
   * backSPGain），而 legacy 侧再被编辑就把它清掉 —— 两边只有一个是真的，见
   * engine/squadPlan.ts。
   */
  squadActions?: SquadAction[];
}

export interface TurnPlannerState {
  odMode: ODMode;
  defaultPassiveOD: number;  // 全局被动OD（每回合固定附加）
  showBreak: boolean;         // 是否显示破坏输入
  showEncounter: boolean;     // 是否显示遭遇战phase
  showPursuit: boolean;       // 是否显示追击
  exScore: boolean;           // ex打分模式：OD上限500/200，额外OD4/OD5回合
  showDrag?: boolean;         // 是否显示拖拽换序手柄
  /**
   * 部队量表：六人全可动的模式开关。
   *
   * 关着时排轴的一切行为、数据与计算都跟没有这个功能时一模一样（legacy 路径原样
   * 不动）；开着时每一回合改成 6 个自选角色的行动格（turns[].squadActions），
   * 计算只读那一份。跟着 state 一起存盘/分享/同步，因为它是这张轴自身的形状。
   */
  squadTable?: boolean;
  /**
   * 角色技能栏的手写覆盖，键是身份序号（见 charIdentity.ts），不是槽位号。
   *
   * 缺这个键（或整个字段）的角色仍走 buildCharSkills 从行动槽自动抽取；有键
   * 就用数组原样显示 —— 包括空数组，那表示「这个角色这一栏我就要空的」，与
   * 「没设置」是两件事，所以删键才是「恢复自动」。
   *
   * 放在 state 里而不是 localStorage：它是轴的内容，存盘轴、分享码、云端同步
   * 要一起带走，不然同一张轴在别人那儿导出的是另一个技能表。
   */
  skillOverrides?: Record<number, string[]>;
  characters: [TurnPlannerChar, TurnPlannerChar, TurnPlannerChar, TurnPlannerChar, TurnPlannerChar, TurnPlannerChar];
  turns: PlannerTurn[];
}

export interface ComputedTurnResult {
  sp: number[];           // SP for each of 6 chars after this turn
  odAssist: number;       // Raw OD before cap (column Y)
  odCapped: number;       // Capped OD (column Z)
  cumulativeDR: number;   // Cumulative DR applied to boss
  remainingDR: number;    // Remaining boss DR
}

// Legacy types kept for backward compatibility
export interface TurnAction {
  charIndex: number;
  charName: string;
  spCost: number;
  spGain: number;
  odGain: number;
  drContribution: number;
}

export interface TurnRow {
  turnNumber: number;
  actions: (TurnAction | null)[];
  passiveOD: number;
  label?: string;
}

// ─── Calculation Result ─────────────────────────────────────
export interface DamageResultData {
  // Skill power
  minPower: number;
  maxPower: number;
  currentPower: number;
  orbPower: number;
  overDiffPower: number;
  skillPower: number;
  multiplier: number;

  // Stats
  stats: Stats;
  hpDeviation: number;
  dpDeviation: number;
  intDeviation: number;
  lukDeviation: number;

  // Buff/Debuff/Weakness totals
  buffTotal: number;
  debuffTotal: number;
  weaknessTotal: number;

  // Equipment
  equipmentBonus: number;

  // Crit damage
  critDamage: number;

  // Computed factors (各乘区因子，供 UI 展示，无需重算)
  passiveAtkSum: number;
  passiveDefSum: number;
  atkFactor: number;       // 加攻区 = (buffTotal + passiveAtkSum + equipmentBonus)/100 + 1
  defFactor: number;       // 降防区 = (debuffTotal + passiveDefSum)/100 + 1
  weaknessFactor: number;  // 弱点区 = (weaponWeak+1) * (elementWeak + weaknessTotal/100 + 1)
  critFactor: number;      // 爆伤区 = critDamage

  // Final damage
  preAttenuation: number;
  postAttenuation: number;
  attenuationApplied: boolean;

  // OD
  odPercent: number;
  odHit: number;

  // Break
  weightedBreak: number;

  // Score
  score: {
    baseScore: number;
    threshold: number;
    damageScore: number;
    shieldScore: number;
    turnCoeff: number;
    totalScore: number;
  } | null;

  // 多体结果（多体开启时才有值）
  multiBody?: {
    perBody: {
      atk: number;              // 该体「加攻区」因子（由该体自己的加攻技能 + 共享被动加攻/装备算出）
      dbf: number;              // 该体「减防区」因子（由该体自己的减防技能 + 共享被动减防算出）
      weakness: number;         // 该体「弱点区」因子（由该体自己的弱点技能 + 共享武器/属性弱点算出）
      preAttenuation: number;   // 该体衰减前伤害
      postAttenuation: number;  // 该体衰减后伤害
    }[];
    averagePreAttenuation: number;
    averagePostAttenuation: number;
  };
}

// ─── History ─────────────────────────────────────────────────
export interface CalcHistoryEntry {
  id?: number;
  uuid?: string;
  timestamp: number;
  label: string;
  input: DamageInput;
  result: DamageResultData;
  notes?: string;
  folderId?: number;
  deleted?: boolean;
}

export interface Folder {
  id?: number;
  name: string;
  type: 'calc' | 'planner';
  timestamp: number;
  sortOrder: number;
  deleted?: boolean;
}

export interface PresetTemplate {
  id?: number;
  name: string;
  timestamp: number;
  buffs: BuffSkill[];
  debuffs: DebuffSkill[];
  weaknesses: WeaknessSkill[];
  equipment: Equipment;
  bonus: BonusArea;
}

export interface DamageInput {
  skill: SkillInput;
  stats: Stats;
  buffs: BuffSkill[];
  debuffs: DebuffSkill[];
  weaknesses: WeaknessSkill[];
  equipment: Equipment;
  bonus: BonusArea;
  od: ODParams;
  break_: BreakParams;
  score: ScoreParams;
  chainMul: number;
  breakMul: number;
  odMul: number;
  floatVal: number;
  bonusDmg: number;
  damageValueOverride?: number;
  exAttenuation?: boolean;  // ex打分：切换 EX 衰减（阈值 1e7）
  // Float probability distribution settings
  superChainHits?: number;
  bigChainHits?: number;
  midChainHits?: number;
  smallChainHits?: number;
  bodyWeightStr?: string;
  multiBody?: MultiBodyConfig; // 多体：每体独立 dbf/weakness 乘数
}

// ─── 攻略资讯 (Guide) ─────────────────────────────────
export type GuideCategory = 'ex' | 'score';   // 异时层EX | 打分EX
export type GuideAttribute = '火' | '冰' | '雷' | '光' | '暗' | '无';
export type GuideStage = 'P1' | 'P2';
export type GuideStatus = 'pending' | 'approved' | 'rejected';

export interface GuideTeamSlot {
  characterId: number;   // medalData 角色 id (0~63)
  skin?: string;         // 皮肤 id（缺省=原皮，兼容旧数据），见 guideData.getCharSkins
  break: number;         // 突破数 0~4
}

export interface GuideEntry {
  id?: number;
  uuid?: string;         // Supabase 主键
  category: GuideCategory;
  period: number;        // 期数
  stage?: GuideStage;    // 仅异时层EX
  attribute: GuideAttribute;
  weather?: boolean;     // 需要天气（仅异时层EX）
  turns: number;         // 1~15
  team: GuideTeamSlot[]; // 长度固定 6
  author: string;
  videoUrl?: string;
  imageUrl?: string;
  notes?: string;
  score?: number;        // 仅打分EX
  status: GuideStatus;
  userId: string;        // 投稿者 Supabase 用户 id
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
  likeCount?: number;    // 点赞数（数据库同步）
}

export interface GuideComment {
  uuid: string;
  entryId: string;
  userId: string;
  author: string;        // 登录用户名（展示用）
  content: string;
  createdAt: number;
}
