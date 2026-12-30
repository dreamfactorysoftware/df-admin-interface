import { NgFor, NgIf } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  ViewChild,
  inject,
} from '@angular/core';
import { DaySlots, slotLabel } from '../../utils/calendar-date';
import { ChartSeries, niceTicks } from '../../utils/chart-series';
import { formatUSD } from '../../utils/cost';

interface Layer {
  key: string;
  color: string;
  d: string;
}
interface Tick {
  at: number;
  label: string;
}
interface Readout {
  left: number;
  flip: boolean;
  title: string;
  total: string | null;
  rows: { label: string; color: string; value: string }[];
}

const COUNT = new Intl.NumberFormat('en-US');
const AXIS_COUNT = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const AXIS_USD = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  minimumFractionDigits: 0,
  maximumSignificantDigits: 3,
});

const TOP = 10;
const BOTTOM = 26;
const COLUMN_MAX = 24;
/** Width of one character of the axis font: 11px mono. */
const CHAR = 6.6;

/**
 * Stacked columns over time. Colours are CSS tokens, so the theme switch
 * repaints without a redraw. Pointer and arrow keys read one column.
 */
@Component({
  selector: 'df-columns-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf],
  template: `
    <div
      #plot
      class="chart"
      tabindex="0"
      role="group"
      [attr.aria-label]="title + '. Arrow keys read one column at a time.'"
      [style.height.px]="height">
      <svg aria-hidden="true" [attr.width]="width" [attr.height]="height">
        <rect
          *ngIf="active >= 0"
          class="chart__band"
          [attr.x]="left + active * slot"
          [attr.y]="0"
          [attr.width]="slot"
          [attr.height]="base" />
        <g class="chart__grid">
          <line
            *ngFor="let t of yTicks; trackBy: trackIndex"
            [attr.x1]="left"
            [attr.x2]="width"
            [attr.y1]="t.at"
            [attr.y2]="t.at" />
        </g>
        <path
          *ngFor="let l of layers; trackBy: trackLayer"
          [attr.d]="l.d"
          [style.fill]="l.color"
          [class.chart__faded]="!!highlight && l.key !== highlight" />
        <g class="chart__axis">
          <text
            *ngFor="let t of yTicks; trackBy: trackIndex"
            [attr.x]="left - 8"
            [attr.y]="t.at + 4"
            text-anchor="end">
            {{ t.label }}
          </text>
          <text
            *ngFor="let t of xTicks; trackBy: trackIndex"
            class="chart__x"
            [attr.x]="t.at"
            [attr.y]="height - 6"
            text-anchor="middle">
            {{ t.label }}
          </text>
        </g>
      </svg>
      <div aria-live="polite">
        <div
          *ngIf="readout as r"
          class="chart__readout"
          [class.chart__readout--flip]="r.flip"
          [style.left.px]="r.left">
          <div class="chart__readout-head">
            <span>{{ r.title }}</span>
            <span *ngIf="r.total">{{ r.total }}</span>
          </div>
          <div
            *ngFor="let row of r.rows; trackBy: trackIndex"
            class="chart__readout-row">
            <i [style.background]="row.color"></i>
            <span>{{ row.label }}</span>
            <span>{{ row.value }}</span>
          </div>
        </div>
      </div>
    </div>
  `,
  styleUrls: ['./df-columns-chart.component.scss'],
})
export class DfColumnsChartComponent
  implements OnChanges, AfterViewInit, OnDestroy
{
  /** What the columns show, for screen readers: "Cost per day". */
  @Input({ required: true }) title!: string;
  @Input({ required: true }) slots!: DaySlots;
  /** Bottom layer first. */
  @Input({ required: true }) series: ChartSeries[] = [];
  @Input() unit: 'usd' | 'count' = 'count';
  @Input() height = 220;
  /** Key of the one layer to keep in full colour. */
  @Input() highlight: string | null = null;

  width = 720;
  left = 48;
  slot = 0;
  base = 0;
  layers: Layer[] = [];
  xTicks: Tick[] = [];
  yTicks: Tick[] = [];
  active = -1;
  readout: Readout | null = null;

  @ViewChild('plot') private plot!: ElementRef<HTMLElement>;
  private cdr = inject(ChangeDetectorRef);
  private zone = inject(NgZone);
  private observer?: ResizeObserver;
  private listeners = new AbortController();

  ngOnChanges(): void {
    this.draw();
    this.read(this.active);
  }

  ngAfterViewInit(): void {
    const el = this.plot.nativeElement;
    // Outside the zone: a moving pointer must not check the whole page.
    this.zone.runOutsideAngular(() => {
      const on = <K extends keyof HTMLElementEventMap>(
        type: K,
        run: (e: HTMLElementEventMap[K]) => void
      ) => el.addEventListener(type, run, { signal: this.listeners.signal });
      const point = (e: PointerEvent) =>
        this.select(
          Math.floor(
            (e.clientX - el.getBoundingClientRect().left - this.left) /
              this.slot
          )
        );
      on('pointermove', point);
      on('pointerdown', point);
      // A finger that lifts also "leaves"; its reading stays until blur.
      on('pointerleave', e => e.pointerType === 'mouse' && this.select(-1));
      on('blur', () => this.select(-1));
      on('keydown', e => this.onKey(e));
      if (typeof ResizeObserver !== 'undefined') {
        this.observer = new ResizeObserver(() => this.resize(el.clientWidth));
        this.observer.observe(el);
      }
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.listeners.abort();
  }

  trackIndex(i: number): number {
    return i;
  }

  trackLayer(_: number, l: Layer): string {
    return l.key;
  }

  private onKey(e: KeyboardEvent): void {
    const last = this.slots.count - 1;
    const next = {
      ArrowRight: this.active < 0 ? 0 : Math.min(last, this.active + 1),
      ArrowLeft: this.active < 0 ? last : Math.max(0, this.active - 1),
      Home: 0,
      End: last,
      Escape: -1,
    }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      this.select(next);
    }
  }

  private select(i: number): void {
    const active = i >= 0 && i < this.slots.count ? i : -1;
    if (active !== this.active) {
      this.read(active);
      this.cdr.detectChanges();
    }
  }

  private resize(width: number): void {
    if (width > 0 && width !== this.width) {
      this.width = width;
      this.draw();
      this.read(this.active);
      this.cdr.detectChanges();
    }
  }

  private read(i: number): void {
    this.active = i < this.slots.count ? i : -1;
    if (this.active < 0) {
      this.readout = null;
      return;
    }
    const format = (v: number) =>
      this.unit === 'usd' ? formatUSD(v) : COUNT.format(v);
    const rows = this.series
      .map(s => ({ label: s.label, color: s.color, value: s.values[i] }))
      .filter(r => r.value > 0);
    const total = rows.reduce((sum, r) => sum + r.value, 0);
    const center = this.left + (i + 0.5) * this.slot;
    const flip = center > this.width / 2;
    this.readout = {
      left: flip ? center - this.slot / 2 - 8 : center + this.slot / 2 + 8,
      flip,
      title: slotLabel(this.slots, i, true),
      total: rows.length === 1 ? null : format(total),
      // Same order as the stack, top first.
      rows: rows.reverse().map(r => ({ ...r, value: format(r.value) })),
    };
  }

  private draw(): void {
    const n = this.slots.count;
    const sums = Array.from({ length: n }, (_, i) =>
      this.series.reduce((sum, s) => sum + s.values[i], 0)
    );
    const ticks = niceTicks(Math.max(0, ...sums));
    const max = ticks[ticks.length - 1] || 1;
    const labels = ticks.map(v =>
      (this.unit === 'usd' ? AXIS_USD : AXIS_COUNT).format(v)
    );
    this.base = this.height - BOTTOM;
    const y = (v: number) =>
      Math.round(this.base - (v / max) * (this.base - TOP));
    this.yTicks = ticks.map((v, i) => ({ at: y(v) + 0.5, label: labels[i] }));
    this.left = Math.ceil(Math.max(...labels.map(l => l.length)) * CHAR) + 8;
    this.slot = n ? (this.width - this.left) / n : 0;

    const w = Math.max(1, Math.min(COLUMN_MAX, this.slot * 0.7));
    const x = (i: number) => this.left + i * this.slot + (this.slot - w) / 2;
    const below = new Array<number>(n).fill(0);
    const edge = new Array<number>(n).fill(this.base);
    this.layers = this.series.map(s => {
      let d = '';
      s.values.forEach((v, i) => {
        if (v <= 0) {
          return;
        }
        // A 2px gap to the segment below; a sliver stays visible at 1px.
        const bottom = edge[i] - (edge[i] < this.base ? 2 : 0);
        below[i] += v;
        edge[i] = Math.min(y(below[i]), bottom - 1);
        d += `M${x(i).toFixed(1)} ${bottom}h${w.toFixed(1)}V${edge[i]}h-${w.toFixed(1)}Z`;
      });
      return { key: s.key, color: s.color, d };
    });

    // As many labels as fit, always starting with the first column.
    const text = Array.from({ length: n }, (_, i) => slotLabel(this.slots, i));
    const wide = Math.max(0, ...text.map(t => t.length)) * CHAR + 4;
    const every = Math.max(1, Math.ceil((wide + 24) / (this.slot || 1)));
    this.xTicks = [];
    for (let i = 0; i < n; i += every) {
      // The outer labels stay inside the chart.
      const at = this.left + (i + 0.5) * this.slot;
      this.xTicks.push({
        at: Math.min(this.width - wide / 2, Math.max(wide / 2, at)),
        label: text[i],
      });
    }
  }
}
