import * as React from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart, GaugeChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, DatasetComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { tokens, useFluent } from '@fluentui/react-components';

echarts.use([BarChart, LineChart, PieChart, GaugeChart, GridComponent, TooltipComponent, LegendComponent, DatasetComponent, CanvasRenderer]);
export type EChartsOption = echarts.EChartsCoreOption;

/** ECharts themed from the live Fluent tokens (reads CSS variables so dark/contrast/accent changes apply). */
export function Chart({ option, height = 260, onClick }: { option: EChartsOption; height?: number; onClick?: (p: { name: string; dataIndex: number; seriesName?: string }) => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const chart = React.useRef<echarts.ECharts | null>(null);
  const { targetDocument } = useFluent();
  React.useEffect(() => {
    if (!ref.current) return;
    chart.current = echarts.init(ref.current, undefined, { renderer: 'canvas' });
    const ro = new ResizeObserver(() => chart.current?.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      chart.current?.dispose();
    };
  }, []);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || !chart.current) return;
    const css = (v: string) => getComputedStyle(el).getPropertyValue(v.replace(/^var\((--[^)]+)\).*$/, '$1')).trim();
    const fg = css(tokens.colorNeutralForeground2);
    const grid = css(tokens.colorNeutralStroke2);
    const brand = css(tokens.colorBrandBackground);
    const palette = [brand, '#0F7B6C', '#C19C00', '#C50F1F', '#8A2F8E', '#5B5FC7', '#CA5010', '#038387'];
    chart.current.setOption({
      color: palette, textStyle: { color: fg, fontFamily: 'inherit' }, animationDuration: 300,
      grid: { left: 8, right: 12, top: 28, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', backgroundColor: css(tokens.colorNeutralBackground1), borderColor: grid, textStyle: { color: fg } },
      legend: { top: 0, right: 0, textStyle: { color: fg }, itemWidth: 10, itemHeight: 10, icon: 'roundRect' },
      xAxis: { axisLine: { lineStyle: { color: grid } }, axisLabel: { color: fg }, splitLine: { show: false } },
      yAxis: { axisLine: { show: false }, axisLabel: { color: fg }, splitLine: { lineStyle: { color: grid, type: 'dashed' } } },
      ...option,
    } as EChartsOption, true);
    chart.current.off('click');
    if (onClick) chart.current.on('click', (p) => onClick(p as unknown as { name: string; dataIndex: number; seriesName?: string }));
  }, [option, onClick, targetDocument]);
  return <div ref={ref} style={{ width: '100%', height }} role="img" />;
}
