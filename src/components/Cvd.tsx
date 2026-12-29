import { useRecordedSymbol } from '@/hooks/use-recorded-symbol';
import { useEffect, useRef, type MutableRefObject } from 'react';
import { BaselineSeries, CandlestickSeries, HistogramSeries, LineSeries, LineStyle, type AutoscaleInfo, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import type { ProfileChart } from './VolumeProfile';
import { flowOf, sizeDeltas, subscribeFlow, type SizeDelta } from '@/lib/taker-orders';
import { aggregateDeltas, buildCvd, cvdPaneHeight, deltaRank, findDivergences, formatCvd, smallMax, type CvdBar, type CvdSettings, type DeltaBar } from '@/lib/cvd-data';
import { cvdLiveCutoff, cvdPagesFor, cvdRecordedError, ensureCvdPages, joinCvdBars, mergeRecordedCvd, peekCvdPage } from '@/lib/cvd-recorded';
import { ensureRecordingStart, recordingStartMs } from '@/lib/footprint-recorded';
import { binanceFootprintFeed, fillRecordedTails, footprintLiveExchange, peekFootprint, recordedTail } from '@/lib/footprint-store';
import { joinsExchanges, openPageMs } from '@/lib/heatmap-exchange';
import { cvdData, loadBinanceCvd, loadBybitCvd, subscribeCvd } from '@/lib/cvd-store';
import { CvdResetPrimitive, checkPaneAlignment, paneTimes } from '@/lib/cvd-pane';

export function Cvd({ chartRef, hostRef, symbol, minutes, source, settings, mobile, revision, onHeight }: {
  chartRef:MutableRefObject<ProfileChart|null>; hostRef:MutableRefObject<HTMLDivElement|null>; symbol:string; minutes:number; source:'binance'|'bybit'; settings:CvdSettings; mobile:boolean; revision:number; onHeight:(ratio:number)=>void;
}) {
  const recordedPair = useRecordedSymbol(symbol,'cvd'), joined = joinsExchanges(symbol);
  const legendRef = useRef<HTMLDivElement>(null), noteRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const heightRef = useRef(onHeight); heightRef.current = onHeight;
  const refreshRef = useRef<(()=>void)|null>(null), sizeRef = useRef<(()=>void)|null>(null);
  useEffect(()=>{ refreshRef.current?.(); },[settings.anchor,settings.unit,settings.largeFrom,settings.divergence]);
  useEffect(()=>{ sizeRef.current?.(); },[settings.height]);
  // BTCUSDT: the forming candle needs Binance trades even when Auto picks Bybit (shared with Footprint, one socket).
  useEffect(()=>{
    if(!recordedPair)return;
    if(joined)return fillRecordedTails(symbol);
    if(source==='binance')return;
    return binanceFootprintFeed(symbol,peekFootprint('binance',symbol)?.tick??.1);
  },[symbol,source,recordedPair,joined]);
  useEffect(()=>{
    const api=chartRef.current, host=hostRef.current, legend=legendRef.current, note=noteRef.current;
    if(!api||api.disposed||!host||!legend||!note)return;
    const chart=api.chart, range=chart.timeScale().getVisibleLogicalRange();
    chart.clearCrosshairPosition();
    const oldMin=chart.priceScale('right',0).options().minimumWidth;
    chart.priceScale('right',0).applyOptions({minimumWidth:84});
    const monochrome=['navy','bw','royal','navypink','gold'].includes(host.closest('[data-theme]')?.getAttribute('data-theme')??'navy');
    chart.applyOptions({layout:{panes:{enableResize:true,separatorColor:api.colors.muted,separatorHoverColor:monochrome?api.colors.muted:api.colors.unsplit}}});
    const pane=chart.addPane();
    const common={priceFormat:{type:'custom' as const,formatter:settings.mode==='Delta %'?(v:number)=>`${v>0?'+':''}${Math.round(v)}%`:formatCvd,minMove:.01},priceLineVisible:false,lastValueVisible:true,autoscaleInfoProvider:(original:()=>AutoscaleInfo|null)=>{const info=original();return info?.priceRange?{...info,priceRange:{minValue:Math.min(0,info.priceRange.minValue),maxValue:Math.max(0,info.priceRange.maxValue)}}:null;}};
    let series:ISeriesApi<'Baseline'>|ISeriesApi<'Candlestick'>|ISeriesApi<'Histogram'>|ISeriesApi<'Line'>;
    const bySize=settings.mode==='By order size',extra:ISeriesApi<'Line'>[]=[];
    if(settings.mode==='Candles') series=chart.addSeries(CandlestickSeries,{...common,upColor:api.colors.up,downColor:api.colors.down,wickUpColor:api.colors.up,wickDownColor:api.colors.down,borderVisible:false},pane.paneIndex());
    else if(bySize){
      for(const color of [api.colors.muted,api.colors.unsplit])extra.push(chart.addSeries(LineSeries,{...common,color,lineWidth:1,crosshairMarkerVisible:false},pane.paneIndex()));
      series=chart.addSeries(LineSeries,{...common,color:api.colors.poc,lineWidth:2,crosshairMarkerVisible:false},pane.paneIndex());
    }
    else if(settings.mode==='Delta histogram'||settings.mode==='Delta %') series=chart.addSeries(HistogramSeries,common,pane.paneIndex());
    else series=chart.addSeries(BaselineSeries,{...common,baseValue:{type:'price',price:0},topLineColor:api.colors.up,bottomLineColor:api.colors.down,topFillColor1:api.colors.up,topFillColor2:'transparent',bottomFillColor1:'transparent',bottomFillColor2:api.colors.down,lineWidth:1},pane.paneIndex());
    series.priceScale().applyOptions({minimumWidth:84,scaleMargins:{top:.24,bottom:.12}});
    series.createPriceLine({price:0,color:api.colors.muted,lineStyle:LineStyle.Dashed,lineWidth:1,axisLabelVisible:false});
    const marks=new CvdResetPrimitive(chart,api.colors.muted,{high:api.colors.down,low:api.colors.up,y:v=>series.priceToCoordinate(v)});pane.attachPrimitive(marks);
    let disposed=false,frame=0,hoverTime:number|null=null, visibleFrom=-Infinity, rebasing:ReturnType<typeof setTimeout>|undefined;
    let rows:CvdBar[]=[],sizes:SizeDelta[]=[],dragged=false,lastHeight=0,loadFrom=Date.now();
    const recorded=()=>{const start=recordingStartMs(symbol);return recordedPair&&start!==null?{start}:null;};
    const position=()=>{
      if(disposed||api.disposed)return;
      const element=pane.getHTMLElement();if(!element||!host.parentElement)return;
      const top=element.getBoundingClientRect().top-host.parentElement.getBoundingClientRect().top;
      legend.style.top=`${Math.round(top+6)}px`;note.style.top=`${Math.round(top+pane.getHeight()-20)}px`;
      host.parentElement.style.setProperty('--cvd-h',`${pane.getHeight()+chart.timeScale().height()+2}px`);
      const ratio=pane.getHeight()/Math.max(1,chart.paneSize(0).height+pane.getHeight());
      if(lastHeight&&dragged&&Math.abs(lastHeight-pane.getHeight())>1)heightRef.current(ratio);
      lastHeight=pane.getHeight();
    };
    const size=()=>{
      if(disposed||api.disposed)return;
      const total=chart.paneSize(0).height+pane.getHeight();
      pane.setHeight(Math.min(Math.max(90,total-90),cvdPaneHeight(total,mobile,settingsRef.current.height)));position();
    };sizeRef.current=size;
    const piece=(text:string,tone:string)=>{const el=document.createElement('span');el.textContent=text;if(tone.startsWith('text-'))el.className=tone;else el.style.color=tone;legend.append(el);};
    const hhmm=(t:number)=>new Date(t).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
    const money=(v:number)=>v>=1e6?`${v/1e6}M`:`${v/1e3}K`;
    const showSizes=()=>{
      const s=settingsRef.current,small=smallMax(s.largeFrom),upto=hoverTime,at=upto===null?sizes.at(-1):sizes.find(b=>b.time===upto);
      legend.replaceChildren();
      piece(`CVD by order size (${s.unit}) `,'text-t-muted');
      piece(`■ Under ${money(small)} ${at?formatCvd(at.small):'—'}  `,api.colors.muted);
      piece(`■ ${money(small)} to ${money(s.largeFrom)} ${at?formatCvd(at.mid):'—'}  `,api.colors.unsplit);
      piece(`■ ${money(s.largeFrom)}+ ${at?formatCvd(at.large):'—'}`,api.colors.poc);
    };
    const renderSizes=()=>{
      const s=settingsRef.current,store=flowOf(source,symbol),since=store.since;
      let small=0,mid=0,large=0;
      sizes=sizeDeltas(store,minutes,smallMax(s.largeFrom),s.largeFrom,s.unit).map(b=>({time:b.time,small:small+=b.small,mid:mid+=b.mid,large:large+=b.large}));
      const times=new Map(sizes.map(b=>[b.time/1000,b]));
      const all=paneTimes(api.series.data().map(b=>Number(b.time)),times.keys());
      const line=(target:ISeriesApi<'Line'>,key:'small'|'mid'|'large')=>target.setData(all.map(time=>{const b=times.get(time);return b?{time:time as UTCTimestamp,value:b[key]}:{time:time as UTCTimestamp};}));
      if(extra[0])line(extra[0],'small');if(extra[1])line(extra[1],'mid');line(series as ISeriesApi<'Line'>,'large');
      marks.setBars([]);showSizes();position();
      note.textContent=since===null?'Waiting for live trades. This view starts when it is opened.':`Live ${joined?'':source==='bybit'?'Bybit ':'Binance '}trades since ${hhmm(since)}. Trades of one order are joined first.${store.broken?' Some minutes in between are missing.':''}`;
      host.dataset['cvdHeight']=String(pane.getHeight());
    };
    const showLegend=()=>{
      if(bySize){showSizes();return;}
      const index=hoverTime===null?rows.length-1:rows.findIndex(b=>b.time===hoverTime),selected=rows[index];
      const s=settingsRef.current;
      legend.replaceChildren();
      const title=document.createElement('span');title.textContent=`CVD (${s.anchor} · ${s.unit}) ${s.anchor==='Continuous'&&rows[0]?`since ${new Date(rows[0].time).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})} `:''}`;title.className='text-t-muted';legend.append(title);
      const value=document.createElement('span');value.textContent=selected?formatCvd(selected.close):'—';value.className=(selected?.close??0)>=0?'text-t-up':'text-t-down';legend.append(value);
      const delta=document.createElement('span');delta.textContent=`  Δ candle ${selected?formatCvd(selected.delta):'—'}`;delta.className=(selected?.delta??0)>=0?'text-t-up':'text-t-down';legend.append(delta);
      if(selected?.share!=null)piece(`  ${selected.share>0?'+':''}${Math.round(selected.share*100)}% of volume`,delta.className);
      const rank=mobile?null:deltaRank(rows,index);if(rank!==null)piece(`  larger than ${Math.round(rank*100)}% of the last ${Math.min(100,index)} candles`,'text-t-muted');
      legend.dataset['value']=String(selected?.close??'');legend.dataset['delta']=String(selected?.delta??'');
    };
    const render=()=>{
      frame=0;if(disposed||api.disposed)return;
      if(bySize){renderSizes();return;}
      let data=cvdData(source,symbol,minutes,settings.mode==='Candles'),recordedNote='';
      const rec=recorded();
      if(rec){
        const older=cvdData('binance',symbol,minutes,settings.mode==='Candles'),now=Date.now();
        const from=Math.max(rec.start,loadFrom),list=cvdPagesFor(from,now).map(index=>peekCvdPage(index,symbol));
        const live=footprintLiveExchange(source,symbol,now);
        const merged=mergeRecordedCvd({from:rec.start,now,pages:list,cutoff:cvdLiveCutoff(list.filter((p):p is NonNullable<typeof p>=>!!p),now),trades:recordedTail(source,symbol,now).trades});
        const at=(t:number)=>new Date(t).toISOString().slice(11,16);
        if(merged){
          const bars:DeltaBar[]=joinCvdBars(older.bars,aggregateDeltas(merged,minutes),rec.start,minutes);
          data={...older,bars,error:'',first:bars[0]?.time??null};
          const early=visibleFrom<rec.start||loadFrom<rec.start;
          recordedNote=joined?`Source: recorded trades from ${at(rec.start)} UTC + live${early?` · before ${at(rec.start)}: not recorded (candle totals)`:''}`:`Source: recorded trades (Binance ${symbol}) from ${at(rec.start)} UTC · ${live==='binance'?'Live candle: Binance':'Live candle: Bybit (different exchange, not comparable)'}${early?` · before ${at(rec.start)}: not recorded (Binance candle totals)`:''}`;
        }else recordedNote=cvdRecordedError(Date.now(), symbol)??'Loading recorded trades…';
      }
      rows=buildCvd(data.bars,settingsRef.current.anchor,settingsRef.current.unit,visibleFrom);
      const times=new Map(rows.map(b=>[b.time/1000,b]));
      // Whitespace at candle times keeps sparse real Bybit history on the shared grid.
      const all=paneTimes(api.series.data().map(b=>Number(b.time)),times.keys());
      if(series.seriesType()==='Candlestick') (series as ISeriesApi<'Candlestick'>).setData(all.map(time=>{const b=times.get(time);return b?{time:time as UTCTimestamp,open:b.open,close:b.close,high:b.path?b.high:Math.max(b.open,b.close),low:b.path?b.low:Math.min(b.open,b.close)}:{time:time as UTCTimestamp};}));
      else if(series.seriesType()==='Histogram') (series as ISeriesApi<'Histogram'>).setData(all.map(time=>{const b=times.get(time);return b?{time:time as UTCTimestamp,value:settings.mode==='Delta %'?(b.share??0)*100:b.delta,color:b.delta>=0?api.colors.up:api.colors.down}:{time:time as UTCTimestamp};}));
      else (series as ISeriesApi<'Baseline'>).setData(all.map(time=>{const b=times.get(time);return b?{time:time as UTCTimestamp,value:b.close}:{time:time as UTCTimestamp};}));
      marks.setBars(rows);
      marks.setLines(settingsRef.current.divergence&&settings.mode!=='Delta histogram'&&settings.mode!=='Delta %'?findDivergences(api.series.data().flatMap(b=>'high' in b?[{time:Number(b.time)*1000,high:b.high,low:b.low}]:[]),rows):[]);showLegend();position();
      note.textContent=recordedNote||(source==='bybit'?`CVD since ${data.first===null?'—':new Date(data.first).toISOString().slice(11,16)} (${joined?'live trades only':'Bybit has no taker history'})${data.error?' · '+data.error:''}`:data.error||(!rows.length?'Loading CVD history…':data.loading?'Loading older CVD…':data.exhausted&&data.first!==null&&visibleFrom<data.first?'Start of available history reached':''));
      legend.dataset['recorded']=recordedNote?'1':'';
      legend.dataset['source']=source;legend.dataset['rows']=String(rows.length);legend.dataset['pages']=String(data.pages);
      host.dataset['cvdHeight']=String(pane.getHeight());
    };
    const openEvery=(page:{to:number;cutoff:number|null})=>openPageMs(symbol,recordedTail(source,symbol).start,page);
    const schedule=()=>{if(!frame&&!disposed)frame=requestAnimationFrame(render);};
    const load=()=>{
      if(bySize)return;
      if(recordedPair){
        const visible=chart.timeScale().getVisibleRange(),from=visible?Number(visible.from)*1000:Date.now();
        const s=settingsRef.current;loadFrom=s.anchor==='Daily UTC'?Math.floor(from/86400000)*86400000:s.anchor==='Weekly'?Math.floor((from-4*86400000)/(7*86400000))*7*86400000+4*86400000:from;
        void ensureRecordingStart(symbol).then(start=>{
          if(disposed)return;schedule();
          if(start!==null)void ensureCvdPages(cvdPagesFor(Math.max(start,loadFrom),Date.now()),symbol,openEvery).then(schedule);
          // Older candles (before the recording) keep Binance candle totals.
          if(start===null||loadFrom<start||source==='binance')void loadBinanceCvd(symbol,minutes,loadFrom).then(schedule);
          if(start===null&&source==='bybit')void loadBybitCvd(symbol).then(schedule);
        });
        return;
      }
      if(source==='bybit'){void loadBybitCvd(symbol).then(schedule);return;}
      const visible=chart.timeScale().getVisibleRange();
      const from=visible?Number(visible.from)*1000:Date.now();
      // Include the current anchor's start when the visible range begins mid-day/week.
      const s=settingsRef.current;const anchor=s.anchor==='Daily UTC'?Math.floor(from/86400000)*86400000:s.anchor==='Weekly'?Math.floor((from-4*86400000)/(7*86400000))*7*86400000+4*86400000:from;
      void loadBinanceCvd(symbol,minutes,anchor).then(schedule);
      if(settings.mode==='Candles'&&minutes>1)void loadBinanceCvd(symbol,1,from).then(schedule);
    };
    refreshRef.current=()=>{load();schedule();};
    const viewport=()=>{
      if(disposed)return;clearTimeout(rebasing);
      rebasing=setTimeout(()=>{if(disposed||api.disposed)return;const v=chart.timeScale().getVisibleRange();visibleFrom=v?Number(v.from)*1000:-Infinity;load();schedule();},200);
    };
    const crosshair:Parameters<typeof chart.subscribeCrosshairMove>[0]=event=>{hoverTime=event.time===undefined?null:Number(event.time)*1000;showLegend();};
    const down=()=>{dragged=true;},up=()=>{position();if(pane.getHeight()<90)pane.setHeight(90);dragged=false;};
    const move=()=>{if(dragged)position();};
    host.addEventListener('pointerdown',down);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
    window.addEventListener('pointermove',move);
    chart.subscribeCrosshairMove(crosshair);chart.timeScale().subscribeVisibleLogicalRangeChange(viewport);
    const observer=new ResizeObserver(()=>{position();if(pane.getHeight()<90)pane.setHeight(90);});observer.observe(host);
    // Every trade arrives here; four redraws a second are enough for lines per candle.
    let slow:ReturnType<typeof setTimeout>|undefined;
    const calm=()=>{slow??=setTimeout(()=>{slow=undefined;schedule();},250);};
    const unsubscribe=bySize?subscribeFlow(source,symbol,calm):subscribeCvd(schedule);
    // Recorded mode: repaint the forming candle from live Binance trades once a second and refresh the open page.
    const ticker=recordedPair?setInterval(()=>{schedule();const start=recordingStartMs(symbol);if(start!==null)void ensureCvdPages(cvdPagesFor(Math.max(start,Date.now()-(joined?600000:60000)),Date.now()),symbol,openEvery).then(schedule);},1000):undefined;
    const alignment=()=>checkPaneAlignment(chart);
    (window as Window&{checkPaneAlignment?:typeof alignment}).checkPaneAlignment=alignment;
    size();load();schedule();if(range)chart.timeScale().setVisibleLogicalRange(range);viewport();
    return()=>{
      disposed=true;clearInterval(ticker);cancelAnimationFrame(frame);clearTimeout(rebasing);clearTimeout(slow);unsubscribe();observer.disconnect();host.removeEventListener('pointerdown',down);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);window.removeEventListener('pointermove',move);refreshRef.current=null;sizeRef.current=null;
      const w=window as Window&{checkPaneAlignment?:typeof alignment};if(w.checkPaneAlignment===alignment)delete w.checkPaneAlignment;
      host.parentElement?.style.removeProperty('--cvd-h');
      if(!api.disposed){chart.clearCrosshairPosition();chart.unsubscribeCrosshairMove(crosshair);chart.timeScale().unsubscribeVisibleLogicalRangeChange(viewport);pane.detachPrimitive(marks);chart.removePane(pane.paneIndex());chart.priceScale('right',0).applyOptions({minimumWidth:oldMin});}
    };
  },[chartRef,hostRef,symbol,minutes,source,settings.mode,mobile,revision,recordedPair,joined]);
  return <><div ref={legendRef} data-testid="cvd-legend" className="pointer-events-none absolute left-3 z-10 max-w-[calc(100%-100px)] text-xs tabular-nums"/><div ref={noteRef} data-testid="cvd-note" className="pointer-events-none absolute left-3 z-10 max-w-[calc(100%-100px)] truncate text-[10px] text-t-muted"/></>;
}