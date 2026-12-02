import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, Output, ViewChild } from '@angular/core';
import type { ECharts, EChartsCoreOption } from 'echarts/core';
@Component({selector:'app-chart',standalone:true,template:`<div #host class="chart" role="img" [attr.aria-label]="label"></div>`})
export class ChartComponent implements AfterViewInit,OnChanges,OnDestroy {
  @Input() option:EChartsCoreOption={};@Input() label='Nutrition chart';@Output() selectPoint=new EventEmitter<number>();
  @ViewChild('host',{static:true}) host!:ElementRef<HTMLDivElement>;private chart?:ECharts;private observer?:ResizeObserver;private disposed=false;
  async ngAfterViewInit(){const [echarts,charts,components,renderers]=await Promise.all([import('echarts/core'),import('echarts/charts'),import('echarts/components'),import('echarts/renderers')]);if(this.disposed)return;
    echarts.use([charts.BarChart,charts.LineChart,charts.PieChart,charts.ScatterChart,components.GridComponent,components.LegendComponent,components.TooltipComponent,renderers.CanvasRenderer]);
    this.chart=echarts.init(this.host.nativeElement);this.chart.setOption(this.option);this.chart.on('click',p=>this.selectPoint.emit(p.dataIndex));
    this.observer=new ResizeObserver(()=>this.chart?.resize());this.observer.observe(this.host.nativeElement);
  }
  ngOnChanges(){this.chart?.setOption(this.option,true);}
  ngOnDestroy(){this.disposed=true;this.observer?.disconnect();this.chart?.dispose();}
}
