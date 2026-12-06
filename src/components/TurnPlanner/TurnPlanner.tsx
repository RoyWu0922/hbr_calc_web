import { useState, useMemo, useEffect, useRef, Fragment, useCallback, type DragEvent } from 'react';
import { TurnPlannerState, PlannerTurn, FrontAction, SquadAction, ODMode, ComputedTurnResult } from '../../types';
import { computeTurnPlanner, createDefaultState } from '../../engine/turnPlanner';
import { SQUAD_SLOT_COUNT, dematerializeSquadTables, dropSquadSnapshot, materializeSquadTables, squadActionsOf } from '../../engine/squadPlan';
import { loadPlannerState, savePlannerState, saveAxle, updateAxle, getSavedAxles, updateAxleLabel, duplicateAxle, deleteAxle, deleteAxles, clearAllAxles, getAllAxles, importAxles, setAxleFolder, type SavedAxle } from '../../utils/plannerStorage';
import { getFolders, createFolder, updateFolder, deleteFolder } from '../../utils/storage';
import { validateAxleImport } from '../../utils/importValidation';
import { copyToClipboard } from '../../utils/copyToast';
import { exportElementToPNG } from '../../utils/exportImage';
import { supabase } from '../../utils/supabase';
import { pullAll } from '../../utils/syncEngine';
import type { Folder } from '../../types';
import { buildChartMeta, buildChartModel, fmtFloat, isExtraRound, isODRound } from './rowChartModel';
import { applyCharEdit, charIdentity, ensureCharIds } from './charIdentity';
import { ChartHost, FORMATS, FORMAT_LABELS, useShowCharSkills, useSimpleFormat, type ChartFormat } from './RowChart';
import { CharSkillEditor } from './CharSkillSummary';

type PlannerSubTab = 'detail' | 'simple' | 'saved';

// ─── Planner Style Presets ─────────────────────────────────────
type PlannerStyleName = '默认' | '晨雾绿' | '樱花拿铁' | '海盐薰衣草' | '抹茶奶昔' | '晚樱浅烟' | '云杉晨曦' | '柑橘薄荷' | '莓果奶昔' | '热带椰风' | '向日葵蓝天' | '蜜桃乌龙' | '浆果薰衣草' | '霓虹日落' | '热带果汁' | '撞色波普' | '电光彩虹' | '糖果撞色' | '赛博朋克' | '马卡龙霓虹' | '复古迪斯科' | '极光彩带' | '火焰冰川' | '水果拼盘' | '未来都市';

// prettier-ignore
const PLANNER_STYLES: Record<PlannerStyleName, Record<string, string>> = {
  '默认': {
    '--planner-col-front': 'rgba(129, 140, 248, 0.08)',
    '--planner-col-back': 'rgba(148, 163, 184, 0.06)',
    '--planner-col-od': 'rgba(251, 191, 36, 0.08)',
    '--simple-slot1': 'rgba(251, 146, 60, 0.1)',
    '--simple-slot2': 'rgba(129, 140, 248, 0.1)',
    '--simple-slot3': 'rgba(52, 211, 153, 0.08)',
  },
  '晨雾绿': {
    '--planner-col-front': 'rgba(167, 213, 176, 0.1)',
    '--planner-col-back': 'rgba(200, 210, 200, 0.06)',
    '--planner-col-od': 'rgba(188, 210, 160, 0.08)',
    '--simple-slot1': 'rgba(167, 213, 176, 0.12)',
    '--simple-slot2': 'rgba(176, 196, 212, 0.1)',
    '--simple-slot3': 'rgba(200, 210, 188, 0.08)',
  },
  '樱花拿铁': {
    '--planner-col-front': 'rgba(244, 194, 194, 0.1)',
    '--planner-col-back': 'rgba(200, 190, 185, 0.06)',
    '--planner-col-od': 'rgba(240, 210, 195, 0.08)',
    '--simple-slot1': 'rgba(244, 194, 194, 0.12)',
    '--simple-slot2': 'rgba(210, 195, 210, 0.1)',
    '--simple-slot3': 'rgba(235, 215, 200, 0.08)',
  },
  '海盐薰衣草': {
    '--planner-col-front': 'rgba(200, 190, 225, 0.1)',
    '--planner-col-back': 'rgba(185, 200, 215, 0.06)',
    '--planner-col-od': 'rgba(240, 220, 230, 0.08)',
    '--simple-slot1': 'rgba(200, 190, 225, 0.12)',
    '--simple-slot2': 'rgba(185, 210, 210, 0.1)',
    '--simple-slot3': 'rgba(215, 205, 220, 0.08)',
  },
  '抹茶奶昔': {
    '--planner-col-front': 'rgba(168, 194, 152, 0.1)',
    '--planner-col-back': 'rgba(200, 195, 180, 0.06)',
    '--planner-col-od': 'rgba(210, 200, 170, 0.08)',
    '--simple-slot1': 'rgba(168, 194, 152, 0.12)',
    '--simple-slot2': 'rgba(190, 200, 175, 0.1)',
    '--simple-slot3': 'rgba(205, 195, 175, 0.08)',
  },
  '晚樱浅烟': {
    '--planner-col-front': 'rgba(230, 195, 200, 0.1)',
    '--planner-col-back': 'rgba(200, 195, 210, 0.06)',
    '--planner-col-od': 'rgba(235, 210, 215, 0.08)',
    '--simple-slot1': 'rgba(230, 195, 200, 0.12)',
    '--simple-slot2': 'rgba(200, 200, 215, 0.1)',
    '--simple-slot3': 'rgba(220, 205, 200, 0.08)',
  },
  '云杉晨曦': {
    '--planner-col-front': 'rgba(175, 195, 195, 0.1)',
    '--planner-col-back': 'rgba(195, 195, 190, 0.06)',
    '--planner-col-od': 'rgba(210, 200, 200, 0.08)',
    '--simple-slot1': 'rgba(175, 195, 195, 0.12)',
    '--simple-slot2': 'rgba(210, 200, 215, 0.1)',
    '--simple-slot3': 'rgba(195, 205, 195, 0.08)',
  },
  '柑橘薄荷': {
    '--planner-col-front': 'rgba(251, 146, 60, 0.12)',
    '--planner-col-back': 'rgba(134, 239, 172, 0.08)',
    '--planner-col-od': 'rgba(250, 204, 21, 0.1)',
    '--simple-slot1': 'rgba(251, 146, 60, 0.14)',
    '--simple-slot2': 'rgba(56, 189, 248, 0.12)',
    '--simple-slot3': 'rgba(134, 239, 172, 0.1)',
  },
  '莓果奶昔': {
    '--planner-col-front': 'rgba(251, 113, 133, 0.12)',
    '--planner-col-back': 'rgba(216, 180, 254, 0.08)',
    '--planner-col-od': 'rgba(244, 114, 182, 0.1)',
    '--simple-slot1': 'rgba(251, 113, 133, 0.14)',
    '--simple-slot2': 'rgba(216, 180, 254, 0.12)',
    '--simple-slot3': 'rgba(134, 239, 172, 0.1)',
  },
  '热带椰风': {
    '--planner-col-front': 'rgba(251, 146, 60, 0.12)',
    '--planner-col-back': 'rgba(56, 189, 248, 0.08)',
    '--planner-col-od': 'rgba(250, 204, 21, 0.1)',
    '--simple-slot1': 'rgba(253, 126, 20, 0.14)',
    '--simple-slot2': 'rgba(134, 239, 172, 0.12)',
    '--simple-slot3': 'rgba(56, 189, 248, 0.1)',
  },
  '向日葵蓝天': {
    '--planner-col-front': 'rgba(250, 204, 21, 0.12)',
    '--planner-col-back': 'rgba(56, 189, 248, 0.08)',
    '--planner-col-od': 'rgba(251, 146, 60, 0.1)',
    '--simple-slot1': 'rgba(250, 204, 21, 0.14)',
    '--simple-slot2': 'rgba(56, 189, 248, 0.12)',
    '--simple-slot3': 'rgba(134, 239, 172, 0.1)',
  },
  '蜜桃乌龙': {
    '--planner-col-front': 'rgba(251, 161, 101, 0.12)',
    '--planner-col-back': 'rgba(180, 130, 80, 0.08)',
    '--planner-col-od': 'rgba(210, 180, 140, 0.1)',
    '--simple-slot1': 'rgba(251, 161, 101, 0.14)',
    '--simple-slot2': 'rgba(134, 239, 172, 0.1)',
    '--simple-slot3': 'rgba(56, 189, 248, 0.08)',
  },
  '浆果薰衣草': {
    '--planner-col-front': 'rgba(192, 38, 211, 0.12)',
    '--planner-col-back': 'rgba(168, 85, 247, 0.08)',
    '--planner-col-od': 'rgba(250, 204, 21, 0.1)',
    '--simple-slot1': 'rgba(192, 38, 211, 0.14)',
    '--simple-slot2': 'rgba(168, 85, 247, 0.12)',
    '--simple-slot3': 'rgba(250, 204, 21, 0.1)',
  },
  '霓虹日落': {
    '--planner-col-front': 'rgba(255, 107, 53, 0.14)',
    '--planner-col-back': 'rgba(58, 12, 163, 0.08)',
    '--planner-col-od': 'rgba(255, 214, 10, 0.12)',
    '--simple-slot1': 'rgba(247, 37, 133, 0.14)',
    '--simple-slot2': 'rgba(6, 214, 160, 0.12)',
    '--simple-slot3': 'rgba(255, 107, 53, 0.12)',
  },
  '热带果汁': {
    '--planner-col-front': 'rgba(255, 51, 102, 0.14)',
    '--planner-col-back': 'rgba(0, 180, 216, 0.08)',
    '--planner-col-od': 'rgba(255, 195, 0, 0.12)',
    '--simple-slot1': 'rgba(46, 204, 113, 0.14)',
    '--simple-slot2': 'rgba(157, 78, 221, 0.12)',
    '--simple-slot3': 'rgba(255, 51, 102, 0.1)',
  },
  '撞色波普': {
    '--planner-col-front': 'rgba(230, 57, 70, 0.14)',
    '--planner-col-back': 'rgba(29, 53, 87, 0.08)',
    '--planner-col-od': 'rgba(244, 211, 94, 0.12)',
    '--simple-slot1': 'rgba(42, 157, 143, 0.14)',
    '--simple-slot2': 'rgba(244, 162, 97, 0.12)',
    '--simple-slot3': 'rgba(230, 57, 70, 0.1)',
  },
  '电光彩虹': {
    '--planner-col-front': 'rgba(255, 0, 110, 0.14)',
    '--planner-col-back': 'rgba(131, 56, 236, 0.08)',
    '--planner-col-od': 'rgba(255, 190, 11, 0.12)',
    '--simple-slot1': 'rgba(251, 86, 7, 0.14)',
    '--simple-slot2': 'rgba(58, 134, 255, 0.12)',
    '--simple-slot3': 'rgba(255, 0, 110, 0.1)',
  },
  '糖果撞色': {
    '--planner-col-front': 'rgba(239, 35, 60, 0.14)',
    '--planner-col-back': 'rgba(76, 201, 240, 0.08)',
    '--planner-col-od': 'rgba(255, 214, 10, 0.12)',
    '--simple-slot1': 'rgba(6, 214, 160, 0.14)',
    '--simple-slot2': 'rgba(201, 24, 74, 0.12)',
    '--simple-slot3': 'rgba(239, 35, 60, 0.1)',
  },
  '赛博朋克': {
    '--planner-col-front': 'rgba(242, 34, 255, 0.14)',
    '--planner-col-back': 'rgba(106, 0, 244, 0.08)',
    '--planner-col-od': 'rgba(204, 255, 0, 0.12)',
    '--simple-slot1': 'rgba(0, 245, 255, 0.14)',
    '--simple-slot2': 'rgba(255, 84, 0, 0.12)',
    '--simple-slot3': 'rgba(242, 34, 255, 0.1)',
  },
  '马卡龙霓虹': {
    '--planner-col-front': 'rgba(255, 77, 109, 0.14)',
    '--planner-col-back': 'rgba(78, 168, 222, 0.08)',
    '--planner-col-od': 'rgba(255, 166, 43, 0.12)',
    '--simple-slot1': 'rgba(255, 77, 109, 0.14)',
    '--simple-slot2': 'rgba(181, 230, 85, 0.12)',
    '--simple-slot3': 'rgba(155, 93, 229, 0.1)',
  },
  '复古迪斯科': {
    '--planner-col-front': 'rgba(214, 40, 40, 0.12)',
    '--planner-col-back': 'rgba(88, 129, 87, 0.08)',
    '--planner-col-od': 'rgba(252, 191, 73, 0.12)',
    '--simple-slot1': 'rgba(214, 40, 40, 0.14)',
    '--simple-slot2': 'rgba(39, 125, 161, 0.12)',
    '--simple-slot3': 'rgba(188, 108, 37, 0.1)',
  },
  '极光彩带': {
    '--planner-col-front': 'rgba(6, 214, 160, 0.14)',
    '--planner-col-back': 'rgba(114, 9, 183, 0.08)',
    '--planner-col-od': 'rgba(255, 234, 0, 0.12)',
    '--simple-slot1': 'rgba(241, 91, 181, 0.14)',
    '--simple-slot2': 'rgba(0, 187, 249, 0.12)',
    '--simple-slot3': 'rgba(6, 214, 160, 0.1)',
  },
  '火焰冰川': {
    '--planner-col-front': 'rgba(208, 0, 0, 0.12)',
    '--planner-col-back': 'rgba(0, 119, 182, 0.08)',
    '--planner-col-od': 'rgba(255, 186, 8, 0.12)',
    '--simple-slot1': 'rgba(220, 47, 2, 0.14)',
    '--simple-slot2': 'rgba(0, 180, 216, 0.12)',
    '--simple-slot3': 'rgba(255, 186, 8, 0.1)',
  },
  '水果拼盘': {
    '--planner-col-front': 'rgba(255, 10, 84, 0.14)',
    '--planner-col-back': 'rgba(61, 90, 128, 0.08)',
    '--planner-col-od': 'rgba(255, 238, 50, 0.12)',
    '--simple-slot1': 'rgba(128, 185, 24, 0.14)',
    '--simple-slot2': 'rgba(255, 159, 28, 0.12)',
    '--simple-slot3': 'rgba(255, 10, 84, 0.1)',
  },
  '未来都市': {
    '--planner-col-front': 'rgba(86, 11, 173, 0.14)',
    '--planner-col-back': 'rgba(67, 97, 238, 0.08)',
    '--planner-col-od': 'rgba(255, 214, 10, 0.12)',
    '--simple-slot1': 'rgba(128, 255, 219, 0.14)',
    '--simple-slot2': 'rgba(255, 22, 84, 0.12)',
    '--simple-slot3': 'rgba(67, 97, 238, 0.1)',
  },
};

function usePlannerStyle() {
  const [style, setStyle] = useState<PlannerStyleName>(() => {
    const saved = localStorage.getItem('planner-style');
    return (saved && saved in PLANNER_STYLES) ? saved as PlannerStyleName : '默认';
  });
  const setAndSave = (s: PlannerStyleName) => { setStyle(s); localStorage.setItem('planner-style', s); };
  return { style, setStyle: setAndSave, vars: PLANNER_STYLES[style] };
}

// ─── Floating OD Panel ────────────────────────────────────────
interface ODShared {
  targets: number;
  odRate: number;
  odRise: number;
}

interface ODRow {
  origHit: number;
  addHit: number;
  earring: boolean;
  fixedOD: number;
  extraODRise: number;
  resist: boolean;   // 抗性：所有hit产生的OD=0，但hit带来的耳环系数对固定OD的影响仍保留
}

// 向下取整到2位小数（对浮点误差鲁棒：先加极小量再 floor，避免 50*1.1056=55.2799… 被截成 55.27）
function floor2(v: number): number {
  return Math.floor(v * 100 + 1e-9) / 100;
}

// 四舍五入到2位小数。只给「OD计算」面板的直充项用（Excel 是 ROUND 不是 ROUNDDOWN），
// 同样加极小量抵消浮点误差，免得正好落在 2 位小数上的值被少算 0.01。
// 注意：详轴表格的 OD 走 engine/turnPlanner.ts 累加 fa.odGain，不经过这里。
function round2(v: number): number {
  return Math.round(v * 100 + 1e-9) / 100;
}

function calcODRow(row: ODRow, shared: ODShared) {
  const { origHit, addHit, earring, fixedOD, extraODRise, resist } = row;
  const { targets, odRate, odRise } = shared;
  const earringVal = earring ? 15 : 0;

  // J: actual OD gain coefficient (Copy-OD method)
  let j: number;
  if (origHit > 9) j = earringVal;
  else if (origHit === 0) j = 0;
  else if (earringVal === 0) j = 0;
  else j = ((origHit - 1) / 9 * (earringVal - 5) + 5);
  // 完整精度，不预先 round 到 4 位小数 —— 与 Excel 和「便捷OD计算」一致。
  // 早先这里 round4 过，会让 fixedOD * j 在部分组合上（正负两个方向）差 0.01。
  j = j / 100 + 1 + (odRise + extraODRise) / 100;

  const part1 = round2(fixedOD * j);
  // 抗性(resist)：所有 hit 产生的 OD = 0；但由 hit 推导的耳环系数 j 对固定OD(part1)的影响仍然保留
  const j25 = floor2(j * 2.5);
  const part2 = resist ? 0 : (origHit + addHit) * Math.floor(j25 * odRate + 1e-9) / 100 * targets;
  const n = (part1 + part2) / 100;
  const actualHits = n * 40;
  return { n, actualHits };
}

const OD_NUM = 'bg-transparent border-0 text-center text-[10px] py-0.5 w-full';

// 浮动 OD 面板的几何常量。宽度必须与下面那个 div 的 w-[320px] 一致：
// 视口收边和拖动上限都按它算。边距留一点，右边竖排那个开关按钮才不会被盖住。
// 高度按 panelRef 量到的实际高度收底边（内容会随行数长），量不到时退回标题栏高，
// 至少保证那根拖动条露在屏幕里。
const OD_PANEL_W = 320;
const OD_PANEL_GAP = 16;
const OD_PANEL_HEADER_H = 60;

// 把面板坐标收进当前视口。面板位置是按「挂载那一刻」的窗口尺寸算的，之后窗口
// 缩小（分屏、横竖屏切换、拖窗口）如果不重新收边，整块会停在屏幕右边外面——
// 点开的表现就是「面板出现了但看不见」。x 留出面板真实宽度，y 保证面板整个
// 底边也留在视口内（面板自己有 max-h-[80vh] + 滚动，超过视口时退化成只留顶部）。
function clampODPos(p: { x: number; y: number }, panelH: number = OD_PANEL_HEADER_H) {
  const maxX = Math.max(0, window.innerWidth - OD_PANEL_W - OD_PANEL_GAP);
  const maxY = Math.max(0, window.innerHeight - Math.max(panelH, OD_PANEL_HEADER_H));
  return { x: Math.min(Math.max(0, p.x), maxX), y: Math.min(Math.max(0, p.y), maxY) };
}

function ODPanel() {
  const [open, setOpen] = useState(false);
  const [shared, setShared] = useState<ODShared>({ targets: 1, odRate: 100, odRise: 0 });
  const [rows, setRows] = useState<ODRow[]>([
    { origHit: 0, addHit: 0, earring: true, fixedOD: 0, extraODRise: 0, resist: false },
  ]);
  const [showHit, setShowHit] = useState(false);
  const [showExtraOD, setShowExtraOD] = useState<Record<number, boolean>>({});
  const [pos, setPos] = useState(() => clampODPos({
    x: window.innerWidth - OD_PANEL_W - OD_PANEL_GAP,
    y: Math.max(0, window.innerHeight / 2 - 250),
  }));
  const dragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0, px: 0, py: 0 });
  const panelRef = useRef<HTMLDivElement>(null);
  // 面板实测高度（含 max-h-[80vh] 截断后的）。量不到时按标题栏高估。
  const panelH = useRef(OD_PANEL_HEADER_H);

  const reclamp = () => setPos(p => clampODPos(p, panelH.current));

  // 视口变了就收一次边，否则缩小窗口后面板会留在原来的右边外面。
  useEffect(() => {
    const onResize = () => setPos(p => clampODPos(p, panelH.current));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // 面板高度会随行数/展开状态变，长高之后原来贴底的坐标会把内容挤出屏幕底部。
  // 量到新高度就按新高度再收一次边。
  useEffect(() => {
    const el = panelRef.current;
    if (!open || !el) return;
    const ro = new ResizeObserver(() => {
      panelH.current = el.offsetHeight;
      setPos(p => clampODPos(p, panelH.current));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  const openPanel = () => { reclamp(); setOpen(true); };

  const onMouseDown = (e: React.MouseEvent) => {
    dragging.current = true;
    dragStart.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
    const onMove = (ev: MouseEvent) => {
      if (!dragging.current) return;
      const next = clampODPos({
        x: dragStart.current.px + ev.clientX - dragStart.current.x,
        y: dragStart.current.py + ev.clientY - dragStart.current.y,
      }, panelH.current);
      // 每次移动都按实际落点重设拖动原点：被视口夹住后继续往回拖能立刻跟上，
      // 中途 resize 也不会因为还按旧原点算而跳一下。
      dragStart.current = { x: ev.clientX, y: ev.clientY, px: next.x, py: next.y };
      setPos(next);
    };
    const onUp = () => { dragging.current = false; document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  const toggleShowHit = () => setShowHit(prev => !prev);

  const addRow = () => setRows(prev => [...prev, { origHit: 0, addHit: 0, earring: true, fixedOD: 0, extraODRise: 0, resist: false }]);
  const removeRow = (i: number) => setRows(prev => prev.filter((_, idx) => idx !== i));

  const updateRow = (i: number, fn: (r: ODRow) => ODRow) => {
    setRows(prev => prev.map((r, idx) => idx === i ? fn(r) : r));
  };

  const [sharedOpen, setSharedOpen] = useState(true);

  // 总计OD：当前所有行的 OD 相加（showHit=hit数模式→折算实际hit；百分比模式→OD%）
  const totalOD = rows.reduce((sum, row) => sum + calcODRow(row, shared).n, 0);

  return (
    <>
      {/* Always-visible tab at right edge */}
      <div
        className="fixed z-50 flex"
        style={{ right: 0, top: '40%' }}
      >
        {!open ? (
          <button
            className="bg-bg-card border border-white/10 border-r-0 rounded-l-lg px-1.5 py-3 text-[11px] text-text-muted hover:text-text-primary transition-colors"
            style={{ writingMode: 'vertical-rl' }}
            onClick={openPanel}
          >
            OD计算
          </button>
        ) : (
          <button
            className="bg-bg-card border border-white/10 rounded-l-lg px-1 py-3 text-[10px] text-text-muted hover:text-text-primary transition-colors"
            onClick={() => setOpen(false)}
          >
            ✕
          </button>
        )}
      </div>

      {/* Draggable panel */}
      {open && (
      <div
        ref={panelRef}
        className="fixed z-50 w-[320px] max-h-[80vh] overflow-y-auto rounded-xl shadow-2xl"
        style={{ left: pos.x, top: pos.y, background: 'var(--app-bg-card)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' }}
      >
        {/* Drag handle */}
        <div
          className="flex items-center justify-between px-3 py-2 cursor-grab active:cursor-grabbing border-b border-white/10 select-none"
          onMouseDown={onMouseDown}
        >
          <span className="text-xs font-bold">OD 计算</span>
          <button className="text-text-muted hover:text-text-primary text-xs" onClick={() => setOpen(false)}>✕</button>
        </div>

        <div className="p-2.5 space-y-2">
          {/* Shared properties — collapsible */}
          <div className="glass-strong rounded-lg !p-2 space-y-1.5">
            <div className="flex items-center justify-between cursor-pointer select-none"
              onClick={() => setSharedOpen(o => !o)}>
              <span className="text-[10px] font-medium text-text-muted">全局属性</span>
              <span className="text-sm text-text-muted">{sharedOpen ? '▾' : '▸'}</span>
            </div>
            {sharedOpen && (
              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <div className="text-[9px] text-text-muted">目标数</div>
                  <input className={OD_NUM} type="text" inputMode="decimal" placeholder="1" value={shared.targets || ''}
                    onChange={e => setShared(s => ({ ...s, targets: Math.round(parseFloat(e.target.value) || 0) }))} />
                </div>
                <div>
                  <div className="text-[9px] text-text-muted">目标OD率%</div>
                  <input className={OD_NUM} type="text" inputMode="decimal" step="0.5" value={shared.odRate || ''}
                    onChange={e => setShared(s => ({ ...s, odRate: parseFloat(e.target.value) || 0 }))} />
                </div>
                <div>
                  <div className="text-[9px] text-text-muted">额外OD上升量%</div>
                  <input className={OD_NUM} type="text" inputMode="decimal" step="0.01" value={shared.odRise || ''}
                    onChange={e => setShared(s => ({ ...s, odRise: parseFloat(e.target.value) || 0 }))} />
                </div>
              </div>
            )}
          </div>

          {/* Column header row */}
          <div className="flex items-center gap-1 px-1 text-[9px] text-text-muted text-center">
            <span className="w-4 flex-shrink-0"></span>
            <span className="flex-1 grid grid-cols-[1fr_1fr_1fr_2fr]">
              <span>技能hit</span>
              <span>附加hit</span>
              <span>固定OD</span>
              <span className="flex justify-between whitespace-nowrap pl-2">
                <span>耳环</span>
                <span className="cursor-pointer hover:text-text-primary" onClick={toggleShowHit}>
                  {showHit ? 'hit数' : '百分比%'}
                </span>
              </span>
            </span>
            <span className="flex-shrink-0" style={{ width: 16 }}></span>
          </div>

          {/* OD rows */}
          <div className="space-y-1">
            {rows.map((row, i) => {
              const r = calcODRow(row, shared);
              return (
                <div key={i} className="glass-strong rounded-lg !p-1.5">
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-text-muted w-4 flex-shrink-0">#{i + 1}</span>
                    <div className="flex-1 grid grid-cols-[1fr_1fr_1fr_2fr]">
                      <input className={OD_NUM} type="text" inputMode="decimal" placeholder="0" value={row.origHit || ''}
                        onChange={e => updateRow(i, r => ({ ...r, origHit: Math.round(parseFloat(e.target.value) || 0) }))} />
                      <input className={OD_NUM} type="text" inputMode="decimal" placeholder="0" value={row.addHit || ''}
                        onChange={e => updateRow(i, r => ({ ...r, addHit: Math.round(parseFloat(e.target.value) || 0) }))} />
                      <input className={OD_NUM} type="text" inputMode="decimal" step="0.1" placeholder="0" value={row.fixedOD || ''}
                        onChange={e => updateRow(i, r => ({ ...r, fixedOD: parseFloat(e.target.value) || 0 }))} />
                      <div className="flex items-center">
                        <label className="cursor-pointer select-none pl-1">
                          <div className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${row.earring ? 'bg-accent border-accent' : 'toggle-off'}`}
                            onClick={() => updateRow(i, r => ({ ...r, earring: !r.earring }))}>
                            {row.earring && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                          </div>
                        </label>
                        <button className="text-xs text-text-muted hover:text-text-primary ml-0.5 leading-none px-0.5"
                          onClick={() => setShowExtraOD(p => ({ ...p, [i]: !p[i] }))}
                          title="额外OD上升量">
                          {showExtraOD[i] ? '▾' : '▸'}
                        </button>
                        <div className="flex items-center gap-1 ml-auto">
                          <span className="text-accent font-bold cursor-pointer select-none text-[10px] border border-white/10 rounded px-1.5 py-0.5 text-center min-w-[48px]"
                            onClick={toggleShowHit} title="点击切换 实际OD%/实际hit数">
                            {showHit
                              ? `${r.actualHits.toFixed(3)}`
                              : `${(r.n * 100).toFixed(2)}%`}
                          </span>
                          <button className="text-text-muted hover:text-accent px-0.5" style={{ width: 14, height: 14, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            onClick={(e) => { e.stopPropagation(); copyToClipboard(showHit ? r.actualHits.toFixed(3) : (r.n * 100).toFixed(2)); }}
                            title="复制数值">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                          </button>
                        </div>
                      </div>
                      {showExtraOD[i] && (
                        <div className="mt-1 flex items-center gap-1">
                          <span className="text-[9px] text-text-muted flex-shrink-0">额外OD上升量%</span>
                          <input className="bg-transparent border border-white/10 rounded text-center text-[10px] py-0.5" style={{ width: 48 }} type="number" step="0.01" placeholder="0"
                            value={row.extraODRise || ''}
                            onChange={e => updateRow(i, r => ({ ...r, extraODRise: parseFloat(e.target.value) || 0 }))} />
                          <label
                            className="flex items-center gap-0.5 cursor-pointer select-none flex-shrink-0"
                            title="抗性：所有 hit 产生的 OD = 0；但由 hit 推导的耳环系数对固定 OD 的影响仍保留">
                            <span className={`text-[9px] flex-shrink-0 ${row.resist ? 'text-red-400' : 'text-text-muted'}`}>抗性</span>
                            <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border transition-all ${row.resist ? 'bg-red-500 border-red-500' : 'toggle-off'}`}
                              onClick={() => updateRow(i, r => ({ ...r, resist: !r.resist }))}>
                              {row.resist && <svg width="8" height="8" viewBox="0 0 12 12" fill="none"><path d="M2.5 6l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                            </div>
                          </label>
                        </div>
                      )}
                    </div>
                    <button className="text-red-400/60 hover:text-red-400 text-xs flex-shrink-0"
                      onClick={() => removeRow(i)}>✕</button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button className="btn btn-secondary btn-xs flex-shrink-0" onClick={addRow}>+ 添加行</button>
            <div className="flex items-center gap-1 ml-auto" title="当前浮窗内所有行的 OD 相加">
              <span className="text-[9px] text-text-muted flex-shrink-0">总计OD</span>
              <span className={`text-[10px] font-bold text-accent min-w-[56px] text-right num ${showHit ? '' : 'tabular-nums'}`}>
                {showHit ? `${(totalOD * 40).toFixed(3)}` : `${(totalOD * 100).toFixed(2)}%`}
              </span>
            </div>
          </div>
        </div>
      </div>
      )}
    </>
  );
}

function fmt(n: number): string {
  if (!isFinite(n)) return '—';
  return Math.round(n).toLocaleString('zh-CN');
}

const OD_MODE_OPTIONS = [
  { value: '300', label: '百分比(300%)' },
  { value: '120', label: 'Hit数(120)' },
] as const;

const EX_OD_MODE_OPTIONS = [
  { value: '500', label: '百分比(500%)' },
  { value: '200', label: 'Hit数(200)' },
] as const;

/** OD cap values for the given mode (normal vs ex打分) */
function odOptionsFor(exScore: boolean) {
  return exScore ? EX_OD_MODE_OPTIONS : OD_MODE_OPTIONS;
}
/** Migrate odMode between normal (300/120) and ex (500/200) scales */
function migrateODMode(exScore: boolean, odMode: number): number {
  if (exScore) return odMode === 300 ? 500 : odMode === 120 ? 200 : odMode;
  return odMode === 500 ? 300 : odMode === 200 ? 120 : odMode;
}

/**
 * 切换 OD 表现形式(% ↔ hit)时, 换算所有 OD 输入值以保留物理 OD 量。
 * 百分比形式(300/500)与 hit 形式(120/200)互转: 数值 × newMode/oldMode
 * (300%→120: ×0.4, 120→300: ×2.5)。同形式切换(如 ex 打分 300↔500 或 120↔200)
 * 只改 odMode, 不换算数值。
 */
function convertODMode(state: TurnPlannerState, oldMode: number, newMode: number): TurnPlannerState {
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
      // 部队量表六格也要跟着换，否则关掉模式再打开（或直接开着模式）OD 换算只落在一半上。
      ...(t.squadActions ? { squadActions: t.squadActions.map(a => ({ ...a, odGain: scale(a.odGain) })) } : {}),
    })),
  };
}

function getODLevel(label: string): number {
  if (label.includes('OD5')) return 5;
  if (label.includes('OD4')) return 4;
  if (label.includes('OD3')) return 3;
  if (label.includes('OD2')) return 2;
  if (label.includes('OD1')) return 1;
  return 0;
}

function getTurnTypeKey(turn: PlannerTurn): string {
  if (turn.turnType === 'extra') return 'extra';
  if (turn.roundLabel.includes('OD内')) return 'odin';
  if (isODRound(turn.roundLabel)) {
    const prefix = turn.roundLabel.startsWith('后置') ? 'post' : 'pre';
    return `od${getODLevel(turn.roundLabel)}${prefix}`;
  }
  return 'normal';
}

function turnTypeToLabel(type: string, normalNum: number): string {
  switch (type) {
    case 'normal': return String(normalNum);
    case 'extra': return '追加';
    case 'odin': return 'OD内';
    case 'od1pre': return '前置OD1';
    case 'od2pre': return '前置OD2';
    case 'od3pre': return '前置OD3';
    case 'od4pre': return '前置OD4';
    case 'od5pre': return '前置OD5';
    case 'od1post': return '后置OD1';
    case 'od2post': return '后置OD2';
    case 'od3post': return '后置OD3';
    case 'od4post': return '后置OD4';
    case 'od5post': return '后置OD5';
    default: return String(normalNum);
  }
}

function emptyFA(): FrontAction {
  return { charIndex: -1, action: '', spCost: 0, spGain: 0, odGain: 0, dr: 0 };
}

function syncNormalLabels(turns: PlannerTurn[]): PlannerTurn[] {
  let counter = 0;
  return turns.map(t => {
    if (!isODRound(t.roundLabel) && !isExtraRound(t.roundLabel) && t.encounterModifier === undefined) {
      counter++;
      const expected = String(counter);
      if (t.roundLabel !== expected) return { ...t, roundLabel: expected };
    }
    return t;
  });
}

/**
 * 读盘、导入、重置的统一入口：补齐身份序号 + 重排回合标号。
 *
 * 老轴、别人给的分享码都没有 `characters[].id`，这里按槽位号补上，于是老数据的
 * 表现和改动前一致；之后入场行换名互换才会真正只动入场行。`characters` 不是数组
 * （分享码被手改坏）就原样放过，交给下游的校验去报错。
 */
function normalizeState(s: TurnPlannerState): TurnPlannerState {
  return {
    ...s,
    characters: Array.isArray(s.characters)
      ? ensureCharIds(s.characters) as TurnPlannerState['characters']
      : s.characters,
    turns: syncNormalLabels(s.turns),
    // 分享码可能被手改过 / 来自没有这个字段的旧版本：非真值一律当关，模式回到
    // 原来的两段式，老轴的表现一点不变。
    squadTable: !!s.squadTable,
  };
}

// ─── Shared tiny input style ──────────────────────────────────
const TINY = 'input-field text-[8px] py-px px-0.5 w-full text-center';
const TINY_NUM = 'input-field text-[8px] py-px px-0 text-center eval-num';

// Auto-eval math expressions on blur (e.g. "1+1" → 2)
function parseInputExpr(v: string): number {
  const s = v.trim();
  if (s === '' || s === '-') return 0;
  if (/[+\-*/]/.test(s) && s.length > 1 && !/^-\d+$/.test(s)) {
    try {
      if (!/^[0-9+\-*/.() ]+$/.test(s)) return parseFloat(s) || 0;
      const r = Function('return (' + s + ')')();
      if (typeof r === 'number' && isFinite(r)) return r;
    } catch { /* fall through */ }
  }
  return parseFloat(s) || 0;
}
// Tiny input that accepts math expressions, evaluates on blur
function EvalInput({ className, value, setValue, placeholder, step, style }: {
  className: string; value: number; setValue: (v: number) => void; placeholder?: string; step?: string; style?: React.CSSProperties;
}) {
  const [text, setText] = useState(String(value || ''));
  useEffect(() => { setText(String(value || '')); }, [value]);
  const flush = () => {
    const v = parseInputExpr(text);
    setValue(v);
  };
  return (
    <input className={className} type="text" inputMode="decimal" step={step} style={style}
      value={text}
      placeholder={placeholder}
      onChange={e => setText(e.target.value)}
      onBlur={flush}
      onKeyDown={e => { if (e.key === 'Enter') flush(); }}
    />
  );
}

// ─── Detail Table ─────────────────────────────────────────────

/**
 * 入场行的角色名输入。
 *
 * 名字不逐键提交，失焦或回车才提交。换名互换（把 A、C 填成对方的名字）是一个
 * 整条记录对调的动作，逐键提交会在中文输入法打「月」到「月歌」的中途撞上别的
 * 槽，把人误换一遍。所以只在提交时跑一次。
 */
function EntryNameInput({ className, style, value, placeholder, onCommit }: {
  className?: string; style?: React.CSSProperties;
  value: string; placeholder?: string;
  onCommit: (v: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  const flush = () => { if (text !== value) onCommit(text); };
  return (
    <input className={className} style={style} type="text" placeholder={placeholder}
      value={text}
      onChange={e => setText(e.target.value)}
      onBlur={flush}
      onKeyDown={e => { if (e.key === 'Enter') { flush(); e.currentTarget.blur(); } }}
    />
  );
}

function DetailTable({
  state, setState, computed,
}: {
  state: TurnPlannerState;
  setState: (s: TurnPlannerState) => void;
  computed: ComputedTurnResult[];
}) {
  const { characters, turns, odMode, showBreak, showEncounter, showPursuit, exScore } = state;
  const showDrag = !!state.showDrag;
  // 部队量表：六人全可动。关着时下面每一条 legacy 分支与引入它之前完全一致。
  const squadMode = !!state.squadTable;
  // OD 当前值显示精度：Hit数模式(120/200)用 3 位小数，百分比模式(300/500)维持 2 位
  const odDec = odMode < 300 ? 3 : 2;
  const odOverflowDec = odMode < 300 ? 3 : 1;

  const updateChar = (i: number, fn: (c: typeof characters[number]) => typeof characters[number]) => {
    // 入场行换名互换的整套规则在 charIdentity.applyCharEdit 里（纯函数，有测试）。
    const edited = applyCharEdit(characters, state.turns, i, fn(characters[i]));
    setState({
      ...state,
      characters: ensureCharIds(edited.characters) as typeof characters,
      turns: edited.turns,
    });
  };

  const updateTurn = (ti: number, fn: (t: PlannerTurn) => PlannerTurn) => {
    let next = turns.map((t, i) => i === ti ? fn(t) : t);
    next = syncNormalLabels(next);
    setState({ ...state, turns: next });
  };

  /**
   * legacy 表格里的行动编辑。除改数据外还要把这一回合的六格快照丢掉：快照是关模式
   * 那一刻压出来的，用户之后在旧式表格里改了行动，再打开部队量表就不该看到旧快照
   * 把他刚改的东西盖回去（见 engine/squadPlan.ts 的 dropSquadSnapshot）。
   */
  const updateLegacyActions = (ti: number, fn: (t: PlannerTurn) => PlannerTurn) => {
    updateTurn(ti, t => dropSquadSnapshot(fn(t)));
  };

  /**
   * 部队量表的第 si 格。前三格同时镜像进 frontActions —— legacy 字段始终是六格的
   * 投影，于是关模式那一刻的快照、导入旧版的程序、以及任何还只认 frontActions 的
   * 地方读到的都是同一套数。
   */
  const updateSquadSlot = (ti: number, si: number, patch: Partial<SquadAction>) => {
    updateTurn(ti, t => {
      const acts = squadActionsOf(t, characters).map((a, i) => (i === si ? { ...a, ...patch } : a));
      const next: PlannerTurn = { ...t, squadActions: acts };
      if (si < 3) {
        const fns = [...t.frontActions] as typeof t.frontActions;
        const a = acts[si];
        fns[si] = { charIndex: a.charIndex, action: a.action, spCost: a.spCost, spGain: a.spGain, odGain: a.odGain, dr: a.dr };
        next.frontActions = fns;
      }
      return next;
    });
  };

  const updateTurnType = (ti: number, typeKey: string, normalNum: number) => {
    const newLabel = turnTypeToLabel(typeKey, normalNum);
    const newTurnType = typeKey === 'extra' ? 'extra' as const : 'normal' as const;
    let next = turns.map((t, i) => i === ti ? { ...t, roundLabel: newLabel, turnType: newTurnType } : t);
    next = syncNormalLabels(next);
    setState({ ...state, turns: next });
  };

  const [deleteMode, setDeleteMode] = useState(false);
  const [delStart, setDelStart] = useState<number | null>(null);
  const [delEnd, setDelEnd] = useState<number | null>(null);

  // Drag-reorder state for the three front actions (same turn only)
  const [drag, setDrag] = useState<{ ti: number; ai: number } | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const moveActionSlot = (fromTi: number, fromAi: number, toTi: number, toAi: number) => {
    if (fromTi !== toTi || fromAi === toAi) return;
    // 部队量表开着时拖的是六格里的任意两格；关着时拖的是前三格（legacy 行为）。
    if (squadMode) {
      updateTurn(toTi, t => {
        const acts = squadActionsOf(t, characters);
        const [moved] = acts.splice(fromAi, 1);
        acts.splice(toAi, 0, moved);
        const fns = [...t.frontActions] as typeof t.frontActions;
        for (let i = 0; i < 3; i++) {
          const a = acts[i];
          fns[i] = { charIndex: a.charIndex, action: a.action, spCost: a.spCost, spGain: a.spGain, odGain: a.odGain, dr: a.dr };
        }
        return { ...t, squadActions: acts, frontActions: fns };
      });
      return;
    }
    updateLegacyActions(toTi, t => {
      const fns = [...t.frontActions] as typeof t.frontActions;
      const [moved] = fns.splice(fromAi, 1);
      fns.splice(toAi, 0, moved);
      return { ...t, frontActions: fns };
    });
  };

  const onDragStartCell = (ti: number, ai: number) => (e: DragEvent) => {
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', `${ti}-${ai}`); } catch { /* no-op */ }
    setDrag({ ti, ai });
  };

  const onDragOverCell = (ti: number, ai: number) => (e: DragEvent) => {
    if (!drag || drag.ti !== ti) return; // 只允许同回合内换序
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOver !== ai) setDragOver(ai);
  };

  const onDropCell = (ti: number, ai: number) => (e: DragEvent) => {
    e.preventDefault();
    if (drag) moveActionSlot(drag.ti, drag.ai, ti, ai);
    setDrag(null);
    setDragOver(null);
  };

  const onDragEndCell = () => { setDrag(null); setDragOver(null); };

  // 键盘导航模式：输入框聚焦时方向键不跳格；Enter 退出聚焦后，方向键在格间移动光标
  const tableRef = useRef<HTMLTableElement | null>(null);
  const navIdxRef = useRef<number | null>(null);

  const highlightNav = (inputs: HTMLElement[], idx: number | null) => {
    inputs.forEach((inp, i) => {
      if (i === idx) {
        inp.style.boxShadow = '0 0 0 1px rgba(245,158,11,0.5)';
      } else if (inp.style.boxShadow) {
        inp.style.boxShadow = '';
      }
    });
  };

  useEffect(() => {
    if (!deleteMode) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setDeleteMode(false); setDelStart(null); setDelEnd(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteMode]);

  const [addTurnText, setAddTurnText] = useState('1');
  const addTurn = () => {
    const n = parseInt(addTurnText) || 1;
    const newTurns: PlannerTurn[] = Array.from({ length: n }, () => ({
      roundLabel: '', turnType: 'normal' as const,
      frontActions: [emptyFA(), emptyFA(), emptyFA()],
      backSPGain: [0, 0, 0],
      jailOD: 0, passiveOD: 0, pursuitOD: 0, passiveDR: 0, bossDR: 0,
    }));
    const next = syncNormalLabels([...turns, ...newTurns]);
    setState({ ...state, turns: next });
  };

  const removeTurn = (ti: number) => {
    if (turns.length <= 1) return;
    let next = turns.filter((_, i) => i !== ti);
    next = syncNormalLabels(next);
    setState({ ...state, turns: next });
  };

  let normalCounter = 0;

  // Pre-compute OD color blocks
  type ODStyle = '' | 'od-block' | 'od-block2' | 'od-block3';
  const odStyles: ODStyle[] = new Array(turns.length).fill('');
  {
    let currentStyle: ODStyle = '';
    let blockIndex = 0;
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (isODRound(t.roundLabel) && !t.roundLabel.includes('OD内')) {
        blockIndex++;
        currentStyle = (['', 'od-block', 'od-block2', 'od-block3'] as const)[blockIndex % 3 || 3];
      } else if (t.roundLabel.includes('OD内')) {
        blockIndex++;
        currentStyle = (['', 'od-block', 'od-block2', 'od-block3'] as const)[blockIndex % 3 || 3];
      } else if (isExtraRound(t.roundLabel)) {
        // inherit
      } else {
        currentStyle = '';
      }
      odStyles[i] = currentStyle;
    }
  }
  const odBlockBg = 'rgba(59,130,246,0.12)';
  const odBlockBg2 = 'rgba(147,51,234,0.12)';
  const odBlockBg3 = 'rgba(234,88,12,0.10)';

  // Display option dropdown (破坏/追击/遭遇战/ex打分)
  const [showOpts, setShowOpts] = useState(false);

  // Skill search
  const [skillSearch, setSkillSearch] = useState('');
  const [showSkillSearch, setShowSkillSearch] = useState(false);
  const matchSet = useMemo(() => {
    if (!skillSearch.trim()) return new Set<string>();
    const q = skillSearch.trim().toLowerCase();
    const m = new Set<string>();
    turns.forEach((turn, ti) => {
      const acts = squadMode ? squadActionsOf(turn, characters) : turn.frontActions;
      acts.forEach((fa, ai) => {
        if (fa.action && fa.action.toLowerCase().includes(q)) m.add(`${ti}-${ai}`);
      });
    });
    return m;
  }, [turns, skillSearch, squadMode, characters]);

  return (
    <div className="card overflow-x-auto">
      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
        {/* shrink-0 + nowrap: this h3 is a flex item next to a toolbar that wants
            ~340px, so on a phone it collapsed to ~18px and rendered one
            character per line (排/轴/详/表). */}
        <h3 className="text-base font-bold shrink-0 whitespace-nowrap">排轴详表</h3>
        <div className="flex gap-1.5 items-center flex-wrap">
          <span className="text-[10px] text-text-muted">OD</span>
          <select className="input-field text-[10px] py-0.5 w-28"
            value={String(odMode)} onChange={e => setState(convertODMode(state, odMode, parseInt(e.target.value)))}>
            {odOptionsFor(exScore).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <div className="relative">
            <button className={`btn btn-xs px-1.5 ${showOpts ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setShowOpts(o => !o)} title="显示选项">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>
              <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>
            </button>
            {showOpts && (
              <div className="absolute right-0 top-full mt-1 z-30 rounded-lg border p-2 flex flex-col gap-1.5 min-w-[110px] shadow-lg"
                style={{ background: 'var(--app-bg)', borderColor: 'var(--app-glass-border)' }}>
                <label className="flex items-center gap-1.5 cursor-pointer select-none text-[10px] text-text-muted" onClick={() => setState({ ...state, showBreak: !showBreak })}>
                  <div className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${showBreak ? 'bg-accent border-accent' : 'toggle-off'}`}>
                    {showBreak && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  </div>
                  破坏
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer select-none text-[10px] text-text-muted" onClick={() => setState({ ...state, showPursuit: !showPursuit })}>
                  <div className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${showPursuit ? 'bg-accent border-accent' : 'toggle-off'}`}>
                    {showPursuit && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  </div>
                  追击
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer select-none text-[10px] text-text-muted" onClick={() => setState({ ...state, showEncounter: !showEncounter })}>
                  <div className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${showEncounter ? 'bg-accent border-accent' : 'toggle-off'}`}>
                    {showEncounter && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  </div>
                  遭遇战
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer select-none text-[10px] text-accent" title="ex打分：OD上限500/200，新增OD4/OD5回合"
                  onClick={() => { const nextEx = !exScore; setState({ ...state, exScore: nextEx, odMode: migrateODMode(nextEx, odMode) as ODMode }); }}>
                  <div className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${exScore ? 'bg-accent border-accent' : 'toggle-off'}`}>
                    {exScore && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  </div>
                  ex打分
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer select-none text-[10px] text-text-muted" title="拖拽换序：拖动手柄左右调整三个主动行动的顺序"
                  onClick={() => setState({ ...state, showDrag: !showDrag })}>
                  <div className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${showDrag ? 'bg-accent border-accent' : 'toggle-off'}`}>
                    {showDrag && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  </div>
                  拖拽换序
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer select-none text-[10px] text-text-muted"
                  title="部队量表：六人全可动，六格各自选人、填技能 / 消耗SP / 获得SP / OD / 破坏。关掉时压回旧式三段轴（六格数据保留，再打开原样恢复）"
                  onClick={() => setState(squadMode
                    ? { ...state, squadTable: false, turns: dematerializeSquadTables(state) }
                    : { ...state, squadTable: true, turns: materializeSquadTables(state) })}>
                  <div className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${squadMode ? 'bg-accent border-accent' : 'toggle-off'}`}>
                    {squadMode && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  </div>
                  部队量表
                </label>
              </div>
            )}
          </div>
          <button className={`btn btn-xs px-1.5 ${deleteMode ? (delStart != null && delEnd != null ? 'bg-red-500/30 text-red-400' : 'bg-red-400/20 text-red-400') : 'btn-secondary'}`}
            title={deleteMode ? (delStart != null && delEnd != null ? '点击删除选中区间' : '点击回合标记起止点') : '区间删除'}
            onClick={() => {
              if (deleteMode && delStart != null && delEnd != null) {
                const lo = Math.min(delStart, delEnd);
                const hi = Math.max(delStart, delEnd);
                const count = hi - lo + 1;
                if (!confirm(`删除第 ${lo + 1} 到第 ${hi + 1} 行，共 ${count} 行？`)) return;
                let next = [...turns];
                next.splice(lo, count);
                next = syncNormalLabels(next);
                setState({ ...state, turns: next });
                setDeleteMode(false); setDelStart(null); setDelEnd(null);
              } else {
                setDeleteMode(!deleteMode);
                setDelStart(null); setDelEnd(null);
              }
            }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            {delStart != null && delEnd != null && <span className="ml-0.5 text-[10px]">{Math.abs(delEnd - delStart) + 1}</span>}
          </button>
          <button className={`px-1 ${showSkillSearch ? 'text-accent' : 'text-text-muted hover:text-accent'}`} title="搜索技能"
            onClick={() => { setShowSkillSearch(p => !p); setSkillSearch(''); }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          </button>
          {showSkillSearch && (
            <div className="relative">
              {skillSearch.trim() && (
                <span className="absolute -top-3 left-0 text-[9px] text-amber-400">{matchSet.size}个匹配</span>
              )}
              <input className="input-field text-[10px] py-0.5 w-24"
                placeholder="搜索技能…"
                autoFocus
                value={skillSearch}
                onChange={e => setSkillSearch(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') { setShowSkillSearch(false); setSkillSearch(''); } }} />
            </div>
          )}
        </div>
      </div>

      <table className="planner-table" ref={tableRef} tabIndex={-1} style={{ outline: 'none' }} onKeyDown={e => {
        const table = tableRef.current;
        if (!table) return;
        if (!['Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) return;
        const target = e.target as HTMLElement;
        const inputs = Array.from(table.querySelectorAll('input:not([type="checkbox"]), select')) as HTMLElement[];

        // 编辑模式：焦点在输入框/下拉上，方向键保留默认（编辑/调值），仅 Enter 退出聚焦进入导航
        if (target.closest('input, select')) {
          if (e.key === 'Enter') {
            const idx = inputs.indexOf(target);
            if (idx < 0) return;
            e.preventDefault();
            navIdxRef.current = idx;
            (target as HTMLElement).blur();
            table.focus({ preventScroll: true });
            highlightNav(inputs, idx);
          }
          return;
        }

        // 导航模式：焦点在 table 容器上，方向键移动描边到相邻格，Enter 进入编辑，Esc 退出
        if (target === table && navIdxRef.current != null) {
          const idx = navIdxRef.current;
          const rowEls = Array.from(table.querySelectorAll('tr'));
          let rowIdx = -1;
          for (let i = 0; i < rowEls.length; i++) {
            if (rowEls[i].contains(inputs[idx])) { rowIdx = i; break; }
          }
          if (rowIdx < 0) return;
          const rowInputs = inputs.filter(inp => rowEls[rowIdx].contains(inp));
          const colIdx = rowInputs.indexOf(inputs[idx]);

          if (e.key === 'Enter') {
            e.preventDefault();
            highlightNav(inputs, null);
            navIdxRef.current = null;
            inputs[idx].focus();
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            highlightNav(inputs, null);
            navIdxRef.current = null;
            return;
          }

          e.preventDefault(); // 阻止方向键滚动页面
          let next = idx;
          if (e.key === 'ArrowDown') {
            for (let r = rowIdx + 1; r < rowEls.length; r++) {
              const nr = inputs.filter(inp => rowEls[r].contains(inp));
              if (nr.length > colIdx) { next = inputs.indexOf(nr[colIdx]); break; }
            }
          } else if (e.key === 'ArrowUp') {
            for (let r = rowIdx - 1; r >= 0; r--) {
              const pr = inputs.filter(inp => rowEls[r].contains(inp));
              if (pr.length > colIdx) { next = inputs.indexOf(pr[colIdx]); break; }
            }
          } else if (e.key === 'ArrowRight' && colIdx < rowInputs.length - 1) {
            next = inputs.indexOf(rowInputs[colIdx + 1]);
          } else if (e.key === 'ArrowLeft' && colIdx > 0) {
            next = inputs.indexOf(rowInputs[colIdx - 1]);
          } else {
            return;
          }

          if (next >= 0 && next !== idx) {
            navIdxRef.current = next;
            highlightNav(inputs, next);
          }
        }
      }} onBlur={e => {
        const t = e.target as unknown as HTMLInputElement;
        if (!t || !t.classList || !t.classList.contains('eval-num')) return;
        const val = parseInputExpr(t.value);
        const plain = parseFloat(t.value);
        if (val !== plain || (isNaN(plain) && !isNaN(val))) {
          const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
          if (nativeInputValueSetter) {
            nativeInputValueSetter.call(t, String(val || ''));
            t.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }
      }}>
        <colgroup>
          <col style={{ width: 48 }} />
          {(squadMode ? [0, 1, 2, 3, 4, 5] : [0, 1, 2]).map(i => {
            const cls = squadMode && i >= 3 ? 'planner-col-back' : 'planner-col-front';
            return (
              <Fragment key={i}>
                <col className={`${cls} planner-col-group-start`} style={{ width: 45 }} />
                <col className={cls} style={{ width: 30 }} />
                <col className={cls} style={{ width: 30 }} />
                <col className={cls} style={{ width: 30 }} />
                {showBreak && <col className={cls} style={{ width: 30 }} />}
              </Fragment>
            );
          })}
          {!squadMode && [1,2,3].map(n => <Fragment key={`b${n}`}>
            <col className="planner-col-back planner-col-group-start" style={{ width: 36 }} />
            <col className="planner-col-back" style={{ width: 30 }} />
          </Fragment>)}
          {showPursuit && <col className="planner-col-od" style={{ width: 36 }} />}
          <col className="planner-col-od planner-col-group-start" style={{ width: 42 }} />
          {showBreak && <col className="planner-col-od" style={{ width: 36 }} />}
          <col className="planner-col-od" style={{ width: showBreak ? 26 : 32 }} />
          {showBreak && <col className="planner-col-od" style={{ width: 26 }} />}
          {showEncounter && <col style={{ width: 22 }} />}
        </colgroup>
        <thead>
          <tr>
            <th className="sticky left-0 bg-bg-card z-10">#</th>
            {(squadMode ? [0, 1, 2, 3, 4, 5] : [0, 1, 2]).map(i => (
              <th key={i} colSpan={showBreak ? 5 : 4} className="text-center">{i < 3 ? `前${i + 1}` : `后${i - 2}`}</th>
            ))}
            {!squadMode && [1, 2, 3].map(n => <th key={`b${n}`} colSpan={2} className="text-center">后{n}</th>)}
            {showPursuit && <th>追击OD</th>}
            <th>被动OD</th>
            {showBreak && <th>被动破坏</th>}
            <th>总计OD</th>
            {showBreak && <th>总计破坏</th>}
          </tr>
        </thead>
        <tbody>
          {/* 入场: name + SP side by side */}
          <tr className="bg-indigo-500/8">
            <td className="font-bold sticky left-0 bg-indigo-500/8 z-10 text-[9px]">入场</td>
            {characters.map((c, i) => (
              <td key={i} colSpan={squadMode ? (showBreak ? 5 : 4) : (i < 3 ? (showBreak ? 5 : 4) : 2)}>
                <div className="flex gap-0.5">
                  <EntryNameInput className={TINY} style={{ flex: 1 }} placeholder={`C${i + 1}`} value={c.name}
                    onCommit={v => updateChar(i, ch => ({ ...ch, name: v }))} />
                  <EvalInput className={TINY} style={{ width: (squadMode || i < 3) ? '28%' : '45%' }} placeholder="SP" value={c.sp}
                    setValue={v => updateChar(i, ch => ({ ...ch, sp: v }))} />
                </div>
              </td>
            ))}
            {showPursuit && <td></td>}
            <td>
              <EvalInput className={`${TINY_NUM} border-0`} value={state.defaultPassiveOD} placeholder="被动"
                setValue={v => setState({ ...state, defaultPassiveOD: v })} />
            </td>
            {showBreak && <td></td>}
            <td></td>
            {showBreak && <td></td>}
          </tr>
          {/* Gap + column labels */}
          <tr className="planner-spacer"><td colSpan={99}></td></tr>
          <tr className="text-text-muted">
            <td className="text-[8px] text-center sticky left-0 bg-bg-card z-10"></td>
            {(squadMode ? [0, 1, 2, 3, 4, 5] : [0, 1, 2]).map(i => <Fragment key={i}>
              <td className="text-[8px] text-center">角色</td>
              <td className="text-[8px] text-center">消耗SP</td>
              <td className="text-[8px] text-center">获得SP</td>
              <td className="text-[8px] text-center">OD</td>
              {showBreak && <td className="text-[8px] text-center">破坏</td>}
            </Fragment>)}
            {!squadMode && [1, 2, 3].map(n => <Fragment key={`b${n}`}>
              <td className="text-[8px] text-center">角色</td>
              <td className="text-[8px] text-center">变化SP</td>
            </Fragment>)}
            <td></td><td></td>
            {showBreak && <td></td>}
          </tr>

          {/* Turns */}
          {turns.map((turn, origTi) => ({ turn, origTi })).filter(({ turn }) => showEncounter || turn.encounterModifier === undefined).map(({ turn, origTi }) => {
            const ti = origTi;
            const isModifier = showEncounter && turn.encounterModifier !== undefined;
            const isOD = isODRound(turn.roundLabel);
            const isExtra = isExtraRound(turn.roundLabel);
            const isODin = turn.roundLabel.includes('OD内');
            const prevTurn = ti > 0 ? turns[ti - 1] : null;
            const prevIsOD = prevTurn ? isODRound(prevTurn.roundLabel) || prevTurn.roundLabel.includes('OD内') : false;
            const prevResult = ti > 0 ? computed[ti - 1] : null;
            const curResult = computed[ti];
            if (!isOD && !isExtra && !isModifier) normalCounter++;
            const normalLabel = (isOD || isExtra || isODin) ? normalCounter + 1 : normalCounter;
            const typeKey = getTurnTypeKey(turn);
            // Extra turns chain red: if current is extra and any preceding turn since last non-OD/non-extra was OD/OD内
            let redChain = isExtra && prevIsOD;
            if (isExtra && !redChain && prevTurn) {
              // Check if prev turn was also a red extra (walk back until we hit OD or non-extra)
              for (let k = ti - 1; k >= 0; k--) {
                const t = turns[k];
                if (isODRound(t.roundLabel) || t.roundLabel.includes('OD内')) { redChain = true; break; }
                if (!isExtraRound(t.roundLabel)) break;
                // If prev turn was extra, keep walking
              }
            }
            const extraIsRed = redChain;
            const odStyle = odStyles[ti];
            const rowBgA = odStyle === 'od-block' ? odBlockBg
              : odStyle === 'od-block2' ? odBlockBg2
              : odStyle === 'od-block3' ? odBlockBg3
              : (isOD || isODin || extraIsRed) ? 'rgba(239,68,68,0.06)' : isExtra ? 'rgba(34,197,94,0.04)' : '';
            const frontIdxSet = new Set(turn.frontActions.map(a => a.charIndex).filter(i => i >= 0));
            // 后1-后3 按身份序号排，不按槽位：入场行换名互换后，后列的人不会重排。
            const backChars = [0, 1, 2, 3, 4, 5]
              .filter(i => !frontIdxSet.has(i))
              .sort((a, b) => charIdentity(characters, a) - charIdentity(characters, b));
            // 部队量表：这一回合实际生效的六格 —— 与引擎、简轴读的是同一个函数。
            const squadActs = squadMode ? squadActionsOf(turn, characters) : null;
            // Auto-number modifier rows
            let modNum = 0;
            if (isModifier) { for (let k = 0; k <= ti; k++) { if (turns[k].encounterModifier !== undefined) modNum++; } }

            // Modifier row: short text, no character slots
            if (isModifier) {
              const modColSpan = squadMode ? (showBreak ? 5 : 4) * SQUAD_SLOT_COUNT : (showBreak ? 5 : 4) * 3 + 6;
              return (
                <tr key={ti} className="planner-mod-row">
                  <td className="text-center sticky left-0 z-10 font-bold text-[10px] text-purple-400"
                    style={{ background: 'rgba(139,92,246,0.08)' }}>
                    词条{modNum}
                  </td>
                  <td colSpan={modColSpan}>
                    <input className="input-field text-[10px] py-0.5 w-full" placeholder="词条内容…"
                      value={turn.encounterModifier || ''}
                      onChange={e => updateTurn(ti, t => ({ ...t, encounterModifier: e.target.value }))} />
                  </td>
                  {showPursuit && (
                    <td>
                      <EvalInput className={`${TINY_NUM} border-0`} value={turn.pursuitOD} placeholder="0"
                        setValue={v => updateTurn(ti, t => ({ ...t, pursuitOD: v }))} />
                    </td>
                  )}
                  <td>
                    <EvalInput className={`${TINY_NUM} border-0`} value={turn.jailOD + turn.passiveOD} placeholder="0"
                      setValue={v => updateTurn(ti, t => ({ ...t, jailOD: v, passiveOD: 0 }))} />
                  </td>
                  {showBreak && (
                    <td>
                      <EvalInput className={`${TINY_NUM} border-0`} value={turn.passiveDR} placeholder="0"
                        setValue={v => updateTurn(ti, t => ({ ...t, passiveDR: v }))} />
                    </td>
                  )}
                  <td className={`text-center font-mono font-bold text-xs relative ${(curResult?.odCapped ?? 0) < 0 ? 'text-red-400' : 'text-accent'}`}>
                    {(curResult?.odAssist ?? 0) - odMode > 0.005 ? <>{odMode}<span className="text-[8px] text-text-muted ml-0.5">+{fmtFloat((curResult?.odAssist ?? 0) - odMode, odOverflowDec)}</span></> : fmtFloat(curResult?.odCapped ?? 0, odDec)}
                    <button className="absolute -right-3 top-1/2 -translate-y-1/2 text-red-400/60 hover:text-red-400 text-sm leading-none"
                      onClick={() => removeTurn(ti)} title="删除">✕</button>
                  </td>
                  {showBreak && <td className="text-center font-mono font-bold text-xs text-text-muted">{fmtFloat(curResult?.cumulativeDR ?? 0, 2)}</td>}
                </tr>
              );
            }

            return (
              <Fragment key={ti}>
                {/* Row A: 角色 + 行动 */}
                <tr className={(isOD && !isODin) ? 'planner-od-start' : ''}>
                  <td className={`text-center sticky left-0 z-10 font-bold text-[12px] bg-bg-card ${(isOD || isODin || extraIsRed) ? 'text-red-400' : isExtra ? 'text-green-400' : ''} ${deleteMode && delStart === origTi ? 'ring-1 ring-red-400' : ''} ${deleteMode && delEnd === origTi ? 'ring-1 ring-red-400' : ''}`}
                    style={{ background: rowBgA || undefined, paddingLeft: deleteMode ? 22 : undefined }} rowSpan={2}
                    onClick={deleteMode ? () => {
                      if (delStart == null) { setDelStart(origTi); setDelEnd(null); }
                      else if (delEnd == null) { setDelEnd(origTi); }
                      else { setDelStart(origTi); setDelEnd(null); }
                    } : undefined}>
                    {deleteMode && (
                      <span className="absolute left-1 top-1/2 -translate-y-1/2 text-[10px] text-red-400 select-none pointer-events-none">
                        {delStart === origTi ? '▼' : delEnd === origTi ? '▲' : ''}
                      </span>
                    )}
                    {!deleteMode && (
                    <button className="absolute -left-3 top-1/2 -translate-y-1/2 text-text-muted/40 hover:text-accent text-xs leading-none w-3 h-3 flex items-center justify-center"
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = [...turns];
                        next.splice(origTi + 1, 0, {
                          roundLabel: '', turnType: 'normal' as const,
                          frontActions: [emptyFA(), emptyFA(), emptyFA()],
                          backSPGain: [0, 0, 0],
                          jailOD: 0, passiveOD: 0, pursuitOD: 0, passiveDR: 0, bossDR: 0,
                        });
                        setState({ ...state, turns: syncNormalLabels(next) });
                      }} title="在下方插入">+</button>
                    )}
                    <select className="w-full h-full border-0 bg-transparent text-center font-bold appearance-none cursor-pointer"
                      style={{ color: 'inherit', fontSize: 'inherit' }}
                      value={typeKey} onChange={e => updateTurnType(ti, e.target.value, normalCounter)}>
                      <option value="normal">{normalLabel}</option>
                      <option value="extra">追加</option>
                      <option value="odin">OD内</option>
                      <option value="od1pre">前置OD1</option>
                      <option value="od2pre">前置OD2</option>
                      <option value="od3pre">前置OD3</option>
                      <option value="od1post">后置OD1</option>
                      <option value="od2post">后置OD2</option>
                      <option value="od3post">后置OD3</option>
                      {exScore && (
                        <>
                          <option value="od4pre">前置OD4</option>
                          <option value="od5pre">前置OD5</option>
                          <option value="od4post">后置OD4</option>
                          <option value="od5post">后置OD5</option>
                        </>
                      )}
                    </select>
                  </td>

                  {/* 部队量表：六格各选一人；关着时是原来的「前三格 + 后三格两列」 */}
                  {squadActs ? squadActs.map((a, si) => (
                    <Fragment key={si}>
                      <td
                        onDragOver={onDragOverCell(ti, si)}
                        onDrop={onDropCell(ti, si)}
                        onDragEnd={onDragEndCell}
                        style={dragOver === si ? { outline: '2px solid rgba(245,158,11,0.7)', outlineOffset: '-2px' } : undefined}
                      >
                        <div className="flex items-center gap-1">
                          {showDrag && (
                            <span
                              draggable
                              onDragStart={onDragStartCell(ti, si)}
                              onDragEnd={onDragEndCell}
                              title="拖拽换序"
                              className="cursor-grab text-text-muted/60 hover:text-accent select-none text-xs leading-none shrink-0 px-0.5"
                            >⠿</span>
                          )}
                          <select className="input-field text-[8px] py-0.5 w-full text-center" value={a.charIndex}
                            onChange={e => updateSquadSlot(ti, si, { charIndex: parseInt(e.target.value) })}>
                            <option value={-1}>—</option>
                            {characters.map((c, ci) => {
                              if (!c.name) return null;
                              // 一个人一回合只动一次：别的格里已经坐着的人不再列出，
                              // 否则同一回合会给他叠两份 SP / OD / 破坏。
                              const taken = squadActs.some((x, xi) => xi !== si && x.charIndex === ci);
                              return taken ? null : <option key={ci} value={ci}>{c.name}</option>;
                            })}
                          </select>
                        </div>
                      </td>
                      <td
                        colSpan={showBreak ? 4 : 3}
                        onDragOver={onDragOverCell(ti, si)}
                        onDrop={onDropCell(ti, si)}
                        onDragEnd={onDragEndCell}
                        style={dragOver === si ? { background: 'rgba(245,158,11,0.15)' } : undefined}
                      >
                        <input className={TINY} type="text" value={a.action} placeholder="行动"
                          style={matchSet.has(`${ti}-${si}`) ? { background: 'rgba(245,158,11,0.3)', borderColor: 'rgba(245,158,11,0.6)' } : undefined}
                          onChange={e => updateSquadSlot(ti, si, { action: e.target.value })} />
                      </td>
                    </Fragment>
                  )) : (
                  <>
                  {/* Front 3 — Row A */}
                  {turn.frontActions.map((fa, ai) => (
                    <Fragment key={ai}>
                      <td
                        onDragOver={onDragOverCell(ti, ai)}
                        onDrop={onDropCell(ti, ai)}
                        onDragEnd={onDragEndCell}
                        style={dragOver === ai ? { outline: '2px solid rgba(245,158,11,0.7)', outlineOffset: '-2px' } : undefined}
                      >
                        <div className="flex items-center gap-1">
                          {showDrag && (
                            <span
                              draggable
                              onDragStart={onDragStartCell(ti, ai)}
                              onDragEnd={onDragEndCell}
                              title="拖拽换序"
                              className="cursor-grab text-text-muted/60 hover:text-accent select-none text-xs leading-none shrink-0 px-0.5"
                            >⠿</span>
                          )}
                          <select className="input-field text-[8px] py-0.5 w-full text-center" value={fa.charIndex}
                            onChange={e => {
                              const ci = parseInt(e.target.value);
                              updateLegacyActions(ti, t => {
                                const fns = [...t.frontActions] as typeof t.frontActions;
                                fns[ai] = { ...fns[ai], charIndex: ci };
                                return { ...t, frontActions: fns };
                              });
                            }}>
                            <option value={-1}>—</option>
                            {characters.map((c, ci) => c.name ? <option key={ci} value={ci}>{c.name}</option> : null)}
                          </select>
                        </div>
                      </td>
                      <td
                        colSpan={showBreak ? 4 : 3}
                        onDragOver={onDragOverCell(ti, ai)}
                        onDrop={onDropCell(ti, ai)}
                        onDragEnd={onDragEndCell}
                        style={dragOver === ai ? { background: 'rgba(245,158,11,0.15)' } : undefined}
                      >
                        <input className={TINY} type="text" value={fa.action} placeholder="行动"
                          style={matchSet.has(`${ti}-${ai}`) ? { background: 'rgba(245,158,11,0.3)', borderColor: 'rgba(245,158,11,0.6)' } : undefined}
                          onChange={e => updateLegacyActions(ti, t => {
                            const fns = [...t.frontActions] as typeof t.frontActions;
                            fns[ai] = { ...fns[ai], action: e.target.value };
                            return { ...t, frontActions: fns };
                          })} />
                      </td>
                    </Fragment>
                  ))}

                  {/* Back 3 */}
                  {[0, 1, 2].map(bi => {
                    const ci = backChars[bi] ?? -1;
                    return (
                      <Fragment key={bi}>
                        <td className="text-center text-[10px] text-text-muted">
                          {ci >= 0 ? characters[ci].name || ci + 1 : null}
                        </td>
                        <td rowSpan={2}>
                          <EvalInput className={TINY_NUM} value={turn.backSPGain[bi]} placeholder="0"
                            setValue={v => updateLegacyActions(ti, t => {
                              const bg = [...t.backSPGain] as typeof t.backSPGain;
                              bg[bi] = v;
                              return { ...t, backSPGain: bg };
                            })} />
                        </td>
                      </Fragment>
                    );
                  })}
                  </>
                  )}

                  {/* 追击OD (rowSpan=2) */}
                  {showPursuit && (
                    <td rowSpan={2}>
                      <EvalInput className={`${TINY_NUM} border-0`} value={turn.pursuitOD} placeholder="0"
                        setValue={v => updateTurn(ti, t => ({ ...t, pursuitOD: v }))} />
                    </td>
                  )}
                  {/* ±OD (rowSpan=2) */}
                  <td rowSpan={2}>
                    <EvalInput className={`${TINY_NUM} border-0`} value={turn.jailOD + turn.passiveOD} placeholder="0"
                      setValue={v => updateTurn(ti, t => ({ ...t, jailOD: v, passiveOD: 0 }))} />
                  </td>
                  {/* 被动破坏 (rowSpan=2) */}
                  {showBreak && (
                    <td rowSpan={2}>
                      <EvalInput className={`${TINY_NUM} border-0`} value={turn.passiveDR} placeholder="0"
                        setValue={v => updateTurn(ti, t => ({ ...t, passiveDR: v }))} />
                    </td>
                  )}

                  {/* 当前OD (rowSpan=2) */}
                  <td className={`text-center font-mono font-bold text-xs ${!showBreak ? 'relative' : ''} ${(curResult?.odCapped ?? 0) < 0 ? 'text-red-400' : 'text-accent'}`} rowSpan={2}>
                    {(curResult?.odAssist ?? 0) - odMode > 0.005 ? <>{odMode}<span className="text-[8px] text-text-muted ml-0.5">+{fmtFloat((curResult?.odAssist ?? 0) - odMode, odOverflowDec)}</span></> : fmtFloat(curResult?.odCapped ?? 0, odDec)}
                    {!showBreak && (
                      <button className="absolute -right-3 top-1/2 -translate-y-1/2 text-red-400/60 hover:text-red-400 text-sm leading-none"
                        onClick={() => removeTurn(ti)} title="删除">✕</button>
                    )}
                  </td>

                  {/* 总计破坏 (rowSpan=2) */}
                  {showBreak && (
                    <td className="text-center font-mono font-bold text-xs text-text-muted relative" rowSpan={2}>
                      {fmtFloat(curResult?.cumulativeDR ?? 0, 2)}
                      <button className="absolute -right-3 top-1/2 -translate-y-1/2 text-red-400/60 hover:text-red-400 text-sm leading-none"
                        onClick={() => removeTurn(ti)} title="删除">✕</button>
                    </td>
                  )}
                  {/* Encounter "+" button */}
                  {showEncounter && (
                    <td rowSpan={2} className="text-center" style={{ width: 22 }}>
                      <button className="text-accent/60 hover:text-accent text-sm leading-none"
                        onClick={() => {
                          const next = [...turns];
                          next.splice(ti + 1, 0, {
                            roundLabel: '', turnType: 'normal' as const,
                            frontActions: [emptyFA(), emptyFA(), emptyFA()],
                            backSPGain: [0, 0, 0],
                            jailOD: 0, passiveOD: 0, pursuitOD: 0, passiveDR: 0, bossDR: 0,
                            encounterModifier: '',
                          });
                          setState({ ...state, turns: syncNormalLabels(next) });
                        }} title="添加词条">+</button>
                    </td>
                  )}
                </tr>

                {/* Row B: SP | 消耗 | 获得 | OD */}
                <tr>
                  {squadActs ? squadActs.map((a, si) => {
                    const curSP = prevResult?.sp[a.charIndex] ?? (a.charIndex >= 0 ? characters[a.charIndex].sp : 0);
                    return (
                      <Fragment key={si}>
                        <td className="text-center font-mono text-xs text-text-muted">{fmt(curSP)}</td>
                        <td><EvalInput className={TINY_NUM} value={a.spCost} placeholder="0"
                          setValue={v => updateSquadSlot(ti, si, { spCost: v })} /></td>
                        <td><EvalInput className={TINY_NUM} value={a.spGain} placeholder="0"
                          setValue={v => updateSquadSlot(ti, si, { spGain: v })} /></td>
                        <td><EvalInput className={TINY_NUM} value={a.odGain} placeholder="0" step="0.1"
                          setValue={v => updateSquadSlot(ti, si, { odGain: v })} /></td>
                        {showBreak && (
                          <td><EvalInput className={TINY_NUM} value={a.dr} placeholder="0" step="0.1"
                            setValue={v => updateSquadSlot(ti, si, { dr: v })} /></td>
                        )}
                      </Fragment>
                    );
                  }) : (<>
                  {turn.frontActions.map((fa, ai) => {
                    const curSP = prevResult?.sp[fa.charIndex] ?? (fa.charIndex >= 0 ? characters[fa.charIndex].sp : 0);
                    return (
                      <Fragment key={ai}>
                        <td className="text-center font-mono text-xs text-text-muted">{fmt(curSP)}</td>
                        <td><EvalInput className={TINY_NUM} value={fa.spCost} placeholder="0"
                          setValue={v => updateLegacyActions(ti, t => {
                            const fns = [...t.frontActions] as typeof t.frontActions;
                            fns[ai] = { ...fns[ai], spCost: v };
                            return { ...t, frontActions: fns };
                          })} /></td>
                        <td><EvalInput className={TINY_NUM} value={fa.spGain} placeholder="0"
                          setValue={v => updateLegacyActions(ti, t => {
                            const fns = [...t.frontActions] as typeof t.frontActions;
                            fns[ai] = { ...fns[ai], spGain: v };
                            return { ...t, frontActions: fns };
                          })} /></td>
                        <td><EvalInput className={TINY_NUM} value={fa.odGain} placeholder="0" step="0.1"
                          setValue={v => updateLegacyActions(ti, t => {
                            const fns = [...t.frontActions] as typeof t.frontActions;
                            fns[ai] = { ...fns[ai], odGain: v };
                            return { ...t, frontActions: fns };
                          })} /></td>
                        {showBreak && (
                          <td><EvalInput className={TINY_NUM} value={fa.dr} placeholder="0" step="0.1"
                            setValue={v => updateLegacyActions(ti, t => {
                              const fns = [...t.frontActions] as typeof t.frontActions;
                              fns[ai] = { ...fns[ai], dr: v };
                              return { ...t, frontActions: fns };
                            })} /></td>
                        )}
                      </Fragment>
                    );
                  })}
                  {/* Back 3 — Row B: SP values */}
                  {[0, 1, 2].map(bi => {
                    const ci = backChars[bi] ?? -1;
                    const curSP = ci >= 0 ? (prevResult?.sp[ci] ?? characters[ci].sp) : 0;
                    return (
                      <td key={bi} className="text-center font-mono text-xs text-text-muted">{fmt(curSP)}</td>
                    );
                  })}
                  </>)}
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>

      <div className="flex items-center mt-2">
        <button className="btn btn-secondary btn-xs flex items-center gap-0.5 whitespace-nowrap" onClick={() => addTurn()}>
          + 添加
          <input className="bg-transparent border-0 text-[10px] py-0 px-0.5 w-6 text-center" type="text" inputMode="numeric"
            value={addTurnText} onClick={e => e.stopPropagation()}
            onChange={e => setAddTurnText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); addTurn(); } }}
            onBlur={() => { if (!addTurnText.trim()) setAddTurnText('1'); }} />
          行
        </button>
        <span className="text-[10px] text-text-muted ml-2">共{turns.length}行</span>
      </div>
    </div>
  );
}

// ─── Simple Table ─────────────────────────────────────────────

function SimpleTable({
  state, computed, score, setScore, turnsCount, setTurnsCount, onTitleChange, onImportState,
  title, setTitle, author, setAuthor, notes, setNotes, onChangeState,
}: {
  state: TurnPlannerState;
  computed: ComputedTurnResult[];
  score: number; setScore: (v: number) => void;
  turnsCount: number; setTurnsCount: (v: number) => void;
  onTitleChange: (t: string) => void;
  onImportState: (s: TurnPlannerState) => void;
  title: string; setTitle: (v: string) => void;
  author: string; setAuthor: (v: string) => void;
  notes: string; setNotes: (v: string) => void;
  /** Writes back into the axle state. Used by the 技能一览 editor, whose edits
   *  live in state so they save and share with the axle. */
  onChangeState: (s: TurnPlannerState) => void;
}) {
  // Every bit of row derivation — the OD tint blocks, the red chain, the
  // modifier numbering, the OD cell, the empty-slot rule — now lives in
  // rowChartModel.ts so all 7 版式 read one source instead of each copying the
  // JSX map that used to sit here.
  const model = useMemo(() => buildChartModel(state, computed), [state, computed]);
  const meta = useMemo(() => buildChartMeta(state, title, author, notes), [state, title, author, notes]);
  const { format, setFormat } = useSimpleFormat();
  // 角色技能栏 visibility. A per-viewer display preference like the 版式, so it
  // lives in localStorage and stays out of TurnPlannerState.
  const { show: showSkills, setShow: setShowSkills } = useShowCharSkills();
  // Whether the 技能一览 editor panel is open. Session-only, like the 版式 menu:
  // it is a piece of UI, not axle content — the EDITS go to state, the fact that
  // the editor happened to be open does not.
  const [editingSkills, setEditingSkills] = useState(false);

  const timelineRef = useRef<HTMLDivElement>(null);

  // Delegates to the shared export util. It carries the theme-following
  // background, the oklch() stripping patch, SVG rendering, plus the two
  // patches this table used to own inline: the <td>/<th> vertical-centering
  // fix (guarded on a <table> being present) and the [data-timeline-export]
  // width expansion for the overflow-x-auto container.
  //
  // The 版式 suffix keeps two exports of the same title from overwriting each
  // other — the whole point of offering formats is to compare them side by side.
  const exportPNG = useCallback(() => {
    const el = timelineRef.current;
    if (!el) { alert('未找到时间线元素'); return; }
    void exportElementToPNG(el, `hbr-timeline-${title || 'axle'}-${format}-${new Date().toISOString().slice(0, 10)}.png`);
  }, [title, format]);

  const shareAxle = () => {
    const data = { title, author, score, turns: turnsCount, notes, state };
    const json = JSON.stringify(data);
    const encoded = btoa(unescape(encodeURIComponent(json)));
    navigator.clipboard.writeText(encoded).then(
      () => alert('分享码已复制到剪贴板'),
      () => {
        const ok = prompt('复制失败，请手动复制:', encoded);
        if (ok) navigator.clipboard.writeText(ok).catch(() => {});
      },
    );
  };

  const importAxle = () => {
    const encoded = prompt('粘贴分享码:');
    if (!encoded) return;
    try {
      const json = decodeURIComponent(escape(atob(encoded)));
      const data = JSON.parse(json);
      if (data.title !== undefined) setTitle(data.title);
      if (data.author !== undefined) setAuthor(data.author);
      if (data.turns !== undefined) setTurnsCount(data.turns);
      if (data.notes !== undefined) setNotes(data.notes);
      if (data.score !== undefined) setScore(data.score);
      if (data.state?.turns?.length > 0) onImportState(data.state);
      alert('导入成功！');
    } catch {
      alert('分享码无效');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="text-sm font-bold">排轴简表</span>
        <button className="btn btn-secondary btn-xs px-2" onClick={shareAxle} title="分享">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
          </svg>
        </button>
        <button className="btn btn-secondary btn-xs px-2" onClick={importAxle} title="导入">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
        </button>
        <button className="btn btn-secondary btn-xs px-2" onClick={exportPNG} title="导出PNG">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
          </svg>
        </button>
        {/* 版式 belongs to this one chart — it is part of the export target, so it
            sits with the chart's own toolbar. The page-level 25 配色主题 stays in
            the page header: different scope, different level. */}
        <select
          className="input-field text-xs py-0.5 w-28"
          value={format}
          onChange={e => setFormat(e.target.value as ChartFormat)}
          title="版式"
        >
          {FORMATS.map(f => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
        </select>
        {/* 角色技能栏. Same scope as 版式 — it is part of the export target, so it
            belongs to this chart's toolbar rather than the page header. A plain
            button, not the app's <Toggle>: that component is a private copy in
            two other files and is not exported, and the toolbar's own idiom is
            an icon button that lights up. */}
        <button
          className={`btn btn-xs px-2 ${showSkills ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setShowSkills(!showSkills)}
          title="角色技能栏（同时影响导出的图片）"
          aria-pressed={showSkills}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/>
            <line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>
          </svg>
        </button>
      </div>
      {/* 移动端纵向堆叠(时间线在介绍卡下方, 整宽可完整截屏), 桌面端并排 */}
      <div className="flex flex-col md:flex-row gap-4 md:items-start">
        {/* Left: Meta inputs */}
        <div className="card space-y-2 text-sm flex-shrink-0 w-full md:w-[400px]">
          <div>
            <div className="input-label">标题</div>
            <input className="input-field text-xs py-1.5" placeholder="第xx期打分 xx队 无限od流" value={title} onChange={e => { setTitle(e.target.value); onTitleChange(e.target.value); }} />
          </div>
          <div>
            <div className="input-label">轴作者</div>
            <input className="input-field text-xs py-1.5" placeholder="作者" value={author} onChange={e => setAuthor(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <div className="input-label">分数</div>
              <input className="input-field text-xs py-1.5" type="number" value={score || ''} placeholder="0" onChange={e => setScore(Math.round(parseFloat(e.target.value) || 0))} />
            </div>
            <div className="flex-1">
              <div className="input-label">回合</div>
              <input className="input-field text-xs py-1.5" type="number" value={turnsCount || ''} placeholder="0" onChange={e => setTurnsCount(Math.round(parseFloat(e.target.value) || 0))} />
            </div>
          </div>
          <div>
            <div className="input-label">队伍组成</div>
            <div className="text-xs">
              前: <span className="font-bold">{meta.front || '—'}</span><br/>
              后: <span className="font-bold">{meta.back || '—'}</span>
            </div>
          </div>
          <div>
            <div className="input-label">备注</div>
            <textarea className="input-field text-xs py-1.5 w-full" rows={3} placeholder="耳环、突破要求等" value={notes} onChange={e => setNotes(e.target.value)} />
          </div>
        </div>

        {/* Right: the chart. ChartHost owns the export container, so all 7 版式
            share one ref and one data-timeline-export marker — which is also why
            no "temporarily switch format to export" logic is needed. */}
        <ChartHost model={model} meta={meta} format={format} hostRef={timelineRef} showSkills={showSkills} skillOverrides={state.skillOverrides} />
      </div>
      {/* 技能一览的手动编辑。放在图表外面（而非 data-timeline-export 里）：
          导出是对那个容器的截图，编辑器若在里面，开着编辑器导出就会把输入框
          一起印进 PNG —— 而那正是用户在调的时候。 */}
      {showSkills && (
        <div className="mt-3">
          <button
            className={`btn btn-xs mb-2 ${editingSkills ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setEditingSkills(!editingSkills)}
            aria-pressed={editingSkills}
            title="手动编辑技能栏的内容（随轴一起保存和分享）"
          >{editingSkills ? '收起技能编辑' : '编辑技能一览'}</button>
          {editingSkills && (
            <CharSkillEditor
              model={model}
              overrides={state.skillOverrides}
              onChange={overrides => {
                // Drop the key entirely when nothing is overridden, so an axle
                // that was edited and then fully reset serialises identically to
                // one that was never touched.
                const next = { ...state };
                if (Object.keys(overrides).length > 0) next.skillOverrides = overrides;
                else delete next.skillOverrides;
                onChangeState(next);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

// ─── Saved Axles ──────────────────────────────────────────────

function SavedAxles({
  onLoad,
}: {
  state: TurnPlannerState;
  onLoad: (entry: SavedAxle) => void;
}) {
  const [entries, setEntries] = useState<SavedAxle[]>([]);
  const [allEntries, setAllEntries] = useState<SavedAxle[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'time' | 'score' | 'turns'>('time');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderFilter, setFolderFilter] = useState<number | 'all' | 'uncategorized'>('all');

  const load = async () => {
    setLoading(true);
    const all = await getSavedAxles();
    // Background sync if logged in
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) pullAll().then(async () => {
        const synced = await getSavedAxles();
        setAllEntries(synced);
        setEntries(synced);
      });
    });
    setAllEntries(all);
    setEntries(all);
    setFolders(await getFolders('planner'));
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    let list = [...allEntries];
    const q = search.trim().toLowerCase();
    if (q) list = list.filter(e => typeof e.label === 'string' && e.label.toLowerCase().includes(q));
    if (sortBy === 'score') list.sort((a, b) => b.score - a.score);
    else if (sortBy === 'turns') list.sort((a, b) => a.turns - b.turns);
    if (folderFilter === 'uncategorized') {
      list = list.filter(e => e.folderId == null);
    } else if (folderFilter !== 'all') {
      list = list.filter(e => e.folderId === folderFilter);
    }
    setEntries(list);
  }, [search, allEntries, sortBy, folderFilter]);

  const handleCopy = async (id: number) => {
    await duplicateAxle(id);
    await load();
  };

  const handleDelete = async (id: number) => {
    if (!confirm('确定删除？')) return;
    await deleteAxle(id);
    setSelectedIds(prev => { const n = new Set(prev); n.delete(id); return n; });
    await load();
  };

  const handleBatchDelete = async () => {
    if (!confirm(`确定删除选中的 ${selectedIds.size} 个轴？`)) return;
    await deleteAxles([...selectedIds]);
    setSelectedIds(new Set());
    await load();
  };

  const startEdit = (id: number, label: string) => {
    setEditingId(id);
    setEditLabel(label);
  };

  const saveEdit = async () => {
    if (editingId == null) return;
    await updateAxleLabel(editingId, editLabel.trim());
    setEditingId(null);
    await load();
  };

  // ─── Export / Import ──────────────────────────────────────

  const handleExport = async () => {
    const all = await getAllAxles();
    // 有勾选的轴时只导出勾选的轴，否则导出全部
    const toExport = selectedIds.size > 0
      ? all.filter(a => a.id != null && selectedIds.has(a.id))
      : all;
    const json = JSON.stringify(toExport, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hbr-planner-axles-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const invalid = validateAxleImport(parsed);
        if (invalid) throw new Error(invalid);
        if (!confirm(`将导入 ${parsed.length} 个轴，确定？`)) return;
        await importAxles(parsed);
        await load();
        alert('导入成功');
      } catch (err) {
        alert('导入失败: ' + (err instanceof Error ? err.message : '无效的JSON文件'));
      }
    };
    input.click();
  };

  if (loading) return <div className="text-text-muted p-4 text-center">加载中...</div>;

  const allSelected = entries.length > 0 && selectedIds.size === entries.length;
  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(entries.map(e => e.id!)));
  };

  return (
    <div className="space-y-4">
      {/* Search + Actions */}
      <div className="card">
        <div className="flex gap-2 items-center">
          <input className="input-field text-sm flex-1" placeholder="搜索轴…"
            value={search} onChange={e => setSearch(e.target.value)} />
          <button className="btn btn-secondary btn-xs" onClick={handleExport}>导出JSON</button>
          <button className="btn btn-secondary btn-xs" onClick={handleImportFile}>导入JSON</button>
          {selectedIds.size > 0 && (
            <button className="btn btn-danger btn-xs" onClick={handleBatchDelete}>删除选中 ({selectedIds.size})</button>
          )}
        </div>
      </div>

      {/* Folder filter */}
      <div className="card">
        <div className="flex gap-1.5 items-center flex-wrap">
          <span className="text-[10px] text-text-muted mr-1">分组:</span>
          {(['all', 'uncategorized'] as const).map(k => (
            <button key={k} onClick={() => setFolderFilter(k)}
              className={`px-2 py-0.5 rounded text-xs ${folderFilter === k ? 'bg-accent/20 text-accent' : 'text-text-muted'}`}>
              {{ all: '全部', uncategorized: '未分类' }[k]}
            </button>
          ))}
          {folders.map(f => (
            <button key={f.id} onClick={() => setFolderFilter(f.id!)}
              className={`px-2 py-0.5 rounded text-xs ${folderFilter === f.id ? 'bg-accent/20 text-accent' : 'text-text-muted'}`}>
              {f.name}
            </button>
          ))}
          <button className="btn btn-xs px-1.5 text-text-muted hover:text-text-primary" title="新建分组"
            onClick={async () => {
              const name = prompt('新建分组名称:');
              if (!name?.trim()) return;
              await createFolder(name.trim(), 'planner');
              setFolders(await getFolders('planner'));
            }}>+</button>
          {folderFilter !== 'all' && folderFilter !== 'uncategorized' && (
            <>
              <button className="btn btn-xs px-1.5 text-text-muted hover:text-text-primary" title="重命名"
                onClick={async () => {
                  const f = folders.find(f => f.id === folderFilter);
                  if (!f) return;
                  const name = prompt('重命名:', f.name);
                  if (!name?.trim()) return;
                  await updateFolder(f.id!, { name: name.trim() });
                  setFolders(await getFolders('planner'));
                }}>✎</button>
              <button className="btn btn-xs px-1.5 text-red-400/60 hover:text-red-400" title="删除分组"
                onClick={async () => {
                  const f = folders.find(f => f.id === folderFilter);
                  if (!f || !confirm(`删除分组 "${f.name}"？条目将移至未分类。`)) return;
                  await deleteFolder(f.id!);
                  setFolderFilter('all');
                  setFolders(await getFolders('planner'));
                  await load();
                }}>✕</button>
            </>
          )}
        </div>
      </div>

      {/* Saved list */}
      <div className="card">
        <div className="flex items-center gap-3 mb-2">
          <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
          <h3 className="text-sm font-bold">已保存的轴 ({entries.length})</h3>
          <div className="flex gap-0 text-[10px]">
            <button onClick={() => setSortBy('time')} className={`px-1.5 py-0.5 rounded ${sortBy === 'time' ? 'bg-accent/20 text-accent' : 'text-text-muted'}`}>时间</button>
            <button onClick={() => setSortBy('score')} className={`px-1.5 py-0.5 rounded ${sortBy === 'score' ? 'bg-accent/20 text-accent' : 'text-text-muted'}`}>分数</button>
            <button onClick={() => setSortBy('turns')} className={`px-1.5 py-0.5 rounded ${sortBy === 'turns' ? 'bg-accent/20 text-accent' : 'text-text-muted'}`}>回合</button>
          </div>
          <div className="flex-1" />
          {entries.length > 0 && (
            <button className="btn btn-danger btn-xs" onClick={async () => {
              if (!confirm('确定清空所有保存的轴？此操作不可恢复。')) return;
              await clearAllAxles();
              await load();
            }}>清空</button>
          )}
        </div>
        {entries.length === 0 ? (
          <div className="text-text-muted text-sm text-center py-8">暂无保存</div>
        ) : (
          <div className="space-y-1.5">
            {entries.map(entry => (
              <div key={entry.id} className="flex items-center gap-2 glass-row p-2">
                <input type="checkbox"
                  checked={selectedIds.has(entry.id!)}
                  onChange={e => {
                    const next = new Set(selectedIds);
                    if (e.target.checked) next.add(entry.id!);
                    else next.delete(entry.id!);
                    setSelectedIds(next);
                  }} />
                <div className="flex-1 min-w-0">
                  {editingId === entry.id ? (
                    <input className="input-field text-xs py-0.5 w-full" value={editLabel}
                      onChange={e => setEditLabel(e.target.value)}
                      onBlur={saveEdit}
                      onKeyDown={e => { if (e.key === 'Enter') saveEdit(); }}
                      autoFocus />
                  ) : (
                    <span className="text-sm cursor-pointer hover:text-accent"
                      onClick={() => entry.id != null && startEdit(entry.id, entry.label)}
                      title="点击编辑名称">
                      {entry.label}
                    </span>
                  )}
                  <div className="text-[10px] text-text-muted">
                    {new Date(entry.timestamp).toLocaleString('zh-CN')}
                    {entry.score > 0 && <span className="ml-3">分数 {entry.score.toLocaleString()}</span>}
                    {entry.turns > 0 && <span className="ml-3">回合 {entry.turns}</span>}
                    {entry.author && <span className="ml-3">作者 {entry.author}</span>}
                    {entry.notes && <span className="ml-3 text-text-muted/70 truncate max-w-[200px] inline-block align-bottom">— {entry.notes}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0 ml-auto">
                  <select className="input-field text-[10px] py-0 w-14" value={entry.folderId ?? ''}
                    onChange={async e => {
                      const v = e.target.value;
                      const fid = v === '' ? undefined : v === '__new__' ? null : parseInt(v);
                      if (fid === null) {
                        const name = prompt('新建分组:');
                        if (!name?.trim()) return;
                        const id = await createFolder(name.trim(), 'planner');
                        await setAxleFolder(entry.id!, id);
                        setFolders(await getFolders('planner'));
                      } else {
                        await setAxleFolder(entry.id!, fid);
                      }
                      await load();
                    }}>
                    <option value="">—</option>
                    {folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                    <option value="__new__">+</option>
                  </select>
                  <button className="btn btn-primary btn-xs px-2" onClick={() => entry.id != null && onLoad(entry)} title="加载">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button className="btn btn-secondary btn-xs px-2" onClick={() => entry.id != null && handleCopy(entry.id)} title="复制">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                </button>
                <button className="btn btn-danger btn-xs px-2" onClick={() => entry.id != null && handleDelete(entry.id)} title="删除">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────

export default function TurnPlanner({ mode, onSwitchToEditor }: { mode: 'editor' | 'saved'; onSwitchToEditor: () => void }) {
  const [subTab, setSubTab] = useState<PlannerSubTab>('detail');
  const [axleScore, setAxleScore] = useState(0);
  const [axleTurns, setAxleTurns] = useState(0);
  const { style, setStyle, vars: styleVars } = usePlannerStyle();
  const [loadedAxleId, setLoadedAxleId] = useState<number | null>(null);
  const [axleTitle, setAxleTitle] = useState('');
  const [simpleTitle, setSimpleTitle] = useState('');
  const [simpleAuthor, setSimpleAuthor] = useState('');
  const [simpleNotes, setSimpleNotes] = useState('');
  const [state, setState] = useState<TurnPlannerState>(() => normalizeState(createDefaultState()));
  const [loaded, setLoaded] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(null);

  useEffect(() => {
    (async () => {
      const saved = await loadPlannerState();
      if (saved && saved.turns.length > 0) {
        setState(normalizeState(saved));
      }
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => savePlannerState(state), 500);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [state, loaded]);

  const computed = useMemo(() => computeTurnPlanner(state), [state]);

  if (!loaded) return <div className="text-text-muted p-8 text-center">加载中...</div>;

  return (
    <div className="space-y-4" style={styleVars as React.CSSProperties}>
      {mode === 'saved' ? (
        <SavedAxles state={state} onLoad={(entry) => {
          const st = entry.state;
          if (!st || !Array.isArray(st.turns) || !Array.isArray(st.characters)) {
            alert('该轴数据不完整，无法加载');
            return;
          }
          setState(normalizeState(st));
          setLoadedAxleId(entry.id ?? null);
          setAxleScore(entry.score ?? 0);
          setAxleTurns(entry.turns ?? 0);
          setSimpleTitle(entry.label ?? '');
          setSimpleAuthor(entry.author ?? '');
          setSimpleNotes(entry.notes ?? '');
          setAxleTitle(entry.label ?? '');
          onSwitchToEditor();
        }} />
      ) : (
        <>
          <div className="flex items-center justify-between">
            <h2 className="page-title">排轴</h2>
            <div className="flex gap-0 items-center">
              <button onClick={() => setSubTab('detail')} className={`sub-tab text-xs ${subTab === 'detail' ? 'active' : ''}`}>排轴</button>
              <button onClick={() => setSubTab('simple')} className={`sub-tab text-xs ${subTab === 'simple' ? 'active' : ''}`}>简轴</button>
              <select className="input-field text-xs py-0.5 w-20 ml-1" value={style} onChange={e => setStyle(e.target.value as PlannerStyleName)}>
                {Object.keys(PLANNER_STYLES).map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <button className="btn btn-secondary btn-xs ml-1 px-2 h-8" title="重置" onClick={() => {
                if (confirm('确定重置排轴？所有未保存的内容将丢失。')) {
                  setState(normalizeState(createDefaultState()));
                }
              }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/>
                </svg>
              </button>
              <button className="btn btn-primary btn-xs ml-1 px-2 h-8" title="保存到记录" onClick={async () => {
                const label = axleTitle.trim() || new Date().toLocaleString('zh-CN');
                if (loadedAxleId != null) {
                  await updateAxle(loadedAxleId, label, state, axleScore, axleTurns, simpleAuthor, simpleNotes);
                  alert('已更新');
                } else {
                  await saveAxle(label, state, axleScore, axleTurns, simpleAuthor, simpleNotes);
                  alert('已保存');
                }
              }}>
                {/* 16px like every sibling — this icon was 32px in the same 40px box,
                    which is why only the save button read as oversized. */}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
                  <polyline points="17 21 17 13 7 13 7 21"/>
                  <polyline points="7 3 7 8 15 8"/>
                </svg>
              </button>
              <button className="btn btn-secondary btn-xs ml-1 px-2 h-8" title="新建排轴"
                onClick={async () => {
                  if (state.turns.length > 1 && confirm('当前有排轴数据，是否保存后再新建？')) {
                    const label = axleTitle.trim() || new Date().toLocaleString('zh-CN');
                    if (loadedAxleId != null) {
                      await updateAxle(loadedAxleId, label, state, axleScore, axleTurns, simpleAuthor, simpleNotes);
                    } else {
                      await saveAxle(label, state, axleScore, axleTurns, simpleAuthor, simpleNotes);
                    }
                  }
                  setState(normalizeState(createDefaultState()));
                  setLoadedAxleId(null); setAxleTitle(''); setSimpleTitle(''); setSimpleAuthor('');
                  setSimpleNotes(''); setAxleScore(0); setAxleTurns(0);
                }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>
            </div>
          </div>
          {subTab === 'detail' ? <DetailTable state={state} setState={setState} computed={computed} /> :
           <SimpleTable state={state} computed={computed} score={axleScore} setScore={setAxleScore} turnsCount={axleTurns} setTurnsCount={setAxleTurns} onTitleChange={setAxleTitle} onImportState={s => setState(normalizeState(s))} title={simpleTitle} setTitle={setSimpleTitle} author={simpleAuthor} setAuthor={setSimpleAuthor} notes={simpleNotes} setNotes={setSimpleNotes} onChangeState={setState} />}
        </>
      )}
      <ODPanel />
    </div>
  );
}
