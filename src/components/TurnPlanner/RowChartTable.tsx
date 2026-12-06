/**
 * 表格 版式 — the original 简轴 table, now driven by the shared model.
 *
 * Deliberately still a real <table>: the exported PNG relied on the table's
 * own layout, and the export util has a <td>/<th> vertical-centering patch
 * guarded on `clonedDoc.querySelector('table')` that only this variant wants.
 *
 * One intentional difference from the row-based variants: an empty slot here
 * renders as a blank cell, not 「—」. That was the existing behaviour and P1 is
 * a no-visual-change refactor, so it stays. Note this is not a `charIndex === -1`
 * check — the model already turned an empty slot into '' and we just print it.
 */
import { Fragment } from 'react';
import type { ChartMeta, ChartModel, ChartModRow, ChartTurnRow } from './rowChartModel';
import { ODValue, labelTone } from './RowChartPrimitives';
import { tableActionColWidth, tableMinWidth } from './chartGeometry';

/**
 * Theme-tied per-slot column tint. This is keyed on SLOT position, which is
 * right for the table because its columns are literally 「行动槽1/2/3」 — but it
 * is exactly why the row-based variants use CHAR_COLORS (per character) instead.
 */
const SIMPLE_SLOT_COLORS = [
  'var(--simple-slot1)',
  'var(--simple-slot2)',
  'var(--simple-slot3)',
] as const;

export function RowChartTable({ model, meta, acWidthTable }: { model: ChartModel; meta: ChartMeta; acWidthTable: number }) {
  // The action columns follow the widest skill instead of a fixed 100px. At
  // `tableLayout: fixed` a cell can never grow to fit its text, so a 12-character
  // skill was cut at the column edge — the 表格 half of the same complaint the
  // row 版式 fixed by measuring. 100px stays the floor.
  //
  // No `width` here on purpose: `.simple-timeline` sets `width: 100% !important`,
  // which beats any inline width, so the colgroup below is what sizes the table
  // and min-width is what makes a narrow host scroll instead of compressing it
  // (see tableMinWidth — the old inline `minWidth: '100%'` was killing the
  // `.planner-table` 760px floor).
  const actionCol = tableActionColWidth(acWidthTable);
  // 行动槽数：常驻 3；部队量表开着时 6（六格各一对「角色 / 行动」列）。
  const slots = model.slotCount;
  const titleCols = 1 + slots * 2 + 1;
  return (
    <table className="planner-table simple-timeline" style={{ tableLayout: 'fixed', minWidth: tableMinWidth(acWidthTable, slots) }}>
      <colgroup>
        <col style={{ width: 56 }} />
        {Array.from({ length: slots }, (_, i) => (
          <Fragment key={i}>
            <col style={{ width: 56, background: SIMPLE_SLOT_COLORS[i % SIMPLE_SLOT_COLORS.length] }} />
            <col style={{ width: actionCol, background: SIMPLE_SLOT_COLORS[i % SIMPLE_SLOT_COLORS.length] }} />
          </Fragment>
        ))}
        <col style={{ width: 64 }} />
      </colgroup>
      <thead>
        <tr>
          <td colSpan={titleCols} className="font-bold text-xs text-center px-2" style={{ borderBottom: 'none' }}>
            【{meta.title || '标题'}】 — 作者: {meta.author || '—'}
          </td>
        </tr>
        <tr>
          <td colSpan={titleCols} className="text-[10px] text-left px-2" style={{ borderBottom: 'none' }}>
            前: <span className="font-bold">{meta.front || '—'}</span> | 后: <span className="font-bold">{meta.back || '—'}</span>
          </td>
        </tr>
        {meta.notes && (
          <tr>
            <td colSpan={titleCols} className="text-[10px] text-left px-2" style={{ borderBottom: 'none', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {' '}{meta.notes}
            </td>
          </tr>
        )}
        <tr>
          <th>回合</th>
          {Array.from({ length: slots }, (_, i) => (
            <th key={i} colSpan={2} className="text-center">行动槽{i + 1}</th>
          ))}
          <th>当前OD</th>
        </tr>
      </thead>
      <tbody>
        {model.rows.map(row => (
          row.kind === 'modifier'
            ? <ModifierRow key={row.key} row={row} slotCount={slots} />
            : <TurnRow key={row.key} row={row} />
        ))}
      </tbody>
    </table>
  );
}

function ModifierRow({ row, slotCount }: { row: ChartModRow; slotCount: number }) {
  return (
    <tr className="planner-mod-row">
      <td className="font-bold text-[10px] text-purple-400">词条{row.modNum}</td>
      <td colSpan={slotCount * 2} className="text-xs text-left pl-1 text-text-muted">{row.text}</td>
      <td className={`font-mono font-bold text-xs text-center ${row.od.negative ? 'text-red-400' : 'text-accent'}`}>
        <ODValue od={row.od} />
      </td>
    </tr>
  );
}

function TurnRow({ row }: { row: ChartTurnRow }) {
  // The trailing space matters: it keeps the od-start class and alt-row from
  // running together into one class name.
  const rowClass = (row.isOD && !row.isODin ? 'planner-od-start ' : '') + (row.stripe ? 'alt-row' : '');
  return (
    <tr className={rowClass}>
      <td className={`font-bold text-xs ${labelTone(row)}`} style={{ background: row.rowBg || undefined }}>
        {row.roundLabel}
      </td>
      {row.slots.map((slot, ai) => (
        <Fragment key={ai}>
          <td className="font-medium text-xs text-right pr-1">{slot.name}</td>
          <td className="text-xs text-left pl-1">{slot.action}</td>
        </Fragment>
      ))}
      <td className={`font-mono font-bold text-xs text-center ${row.od.negative ? 'text-red-400' : 'text-accent'}`}>
        <ODValue od={row.od} />
      </td>
    </tr>
  );
}
