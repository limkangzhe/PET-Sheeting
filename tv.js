"use strict";

// Views read the dashboard model only. No company credentials or sheet URLs belong here.
const TV = (() => {
  const columns = [
    ["goodKg", "正品", "Good", "var(--g)"],
    ["rejectKg", "废品", "Reject", "var(--r)"],
    ["flakesKg", "边料", "Flakes", "var(--a)"],
    ["purgingKg", "机头料", "Purging", "var(--v)"],
    ["lossKg", "无形损耗", "Loss", "var(--b)"]
  ];
  const shift = PetProductionMetrics.shiftStats;
  const icon = name => '<i aria-hidden="true" style="--ico:url(icons/' + name + '.svg)"></i>';
  const small = value => "<small>" + value + "</small>";
  const bold = value => "<b>" + value + "</b>";
  const label = (cn, en) => cn + " " + small(en);
  const row = (a, b, cls = "key") => '<div class="' + cls + '"><span>' + a + "</span>" + b + "</div>";
  const heading = (i, cn, en, suffix = "") => row("<h2>" + icon(i) + label(cn,en) + "</h2>", suffix);
  const sub = (cn, en, suffix) => row("<h3>" + label(cn,en) + "</h3>", suffix);
  const dot = color => '<span class="dot" style="--color:' + color + '"></span>';
  const bar = (value, color) => '<div class="rail"><u style="--color:' + color + ';width:' + clamp(value,0,100) + '%"></u></div>';
  const tons = kg => (kg / 1000).toFixed(2);
  const rate = (kg, total) => total ? (kg / total * 100).toFixed(2) + "%" : "--";
  const missing = () => '<div class="empty">' + icon("triangle-alert") + "时长待核对 / Review required</div>";
  const timeZone = "Asia/Kuala_Lumpur";
  const narrow = () => matchMedia("(max-width:1099px), (max-aspect-ratio:6/5)").matches;
  let viewingDate = "";

  function fit() {
    const tv = el("tv");
    if (narrow()) {
      tv.removeAttribute("style");
      return;
    }
    const scale = Math.min(innerWidth / 1920, innerHeight / 1080);
    tv.style.zoom = scale;
    tv.style.width = Math.min(2400, Math.floor(innerWidth / scale)) + "px";
    tv.style.height = Math.floor(innerHeight / scale) + "px";
  }

  function clock() {
    el("now").textContent = new Date().toLocaleTimeString("en-GB", { timeZone });
  }

  function header(view, record) {
    const picker = el("productionDay");
    const {dates,qualityDates,date} = view;
    const signature = dates.length || qualityDates.length ? dates.join(",")+"|"+qualityDates.join(",") : date;
    if (picker.dataset.dates !== signature) {
      picker.dataset.dates = signature;
      picker.replaceChildren();
      for (const [label,options] of [["生产日报 / Production",dates],["仅质量报表 / Quality only",qualityDates]]) {
        if (!options.length) continue;
        const group = document.createElement("optgroup");
        group.label = label;
        group.append(...options.map(d => new Option(d,d)));
        picker.append(group);
      }
      if (!picker.length) picker.add(new Option("暂无报表 / No data",date));
    }
    if (picker.value !== date) picker.value = date;
    const available = [...dates,...qualityDates].sort();
    const index = available.indexOf(date);
    for (const [id,offset] of [["prevDay",-1],["nextDay",1]]) {
      const target = available[index+offset];
      el(id).disabled = !target;
      el(id).onclick = () => selectDate(target);
    }
    el("latestDay").setAttribute("aria-pressed",String(!view.pinned));
    const line = (record?.lineName || "PET-A01").split("/")[0].trim();
    el("line").textContent = line;
    el("line").title = [record?.lineName,record?.runState,record?.batchStatus].filter(Boolean).join(" · ");
    const day = shift(record || {},"day"), night = shift(record || {},"night");
    const complete = day.reported && night.reported;
    const mismatch = record?.productionBreakdown && day.goodKg + night.goodKg !== record.productionBreakdown.goodKg;
    el("reported").textContent = !view.record ? "无生产日报 / No production report" :
      mismatch || record.needsReview ? "待核对 / Review" : complete ? "早晚班已报 · Complete" :
      day.reported ? "早班已报 · 晚班待报 / Night pending" :
      night.reported ? "早班待报 / Day pending" : "待报 / Pending";
    el("reported").classList.toggle("pending-state", !complete || !!mismatch || !!record?.needsReview);
    const stamp = Date.parse(data.syncedAt);
    const source = /Feishu|飞书/i.test(dataSourceLabel) ? "飞书 / Feishu" :
      /Excel|CSV/i.test(dataSourceLabel) ? "报表 / File" : /Manual/.test(dataSourceLabel) ? "手动 / Manual" : "云端 / Cloud";
    const status = localOverride ? "本机 / Local" : !stamp ? "示例 / Demo" : syncState === "offline" ? "离线 / Offline" : source;
    el("source").innerHTML = bold(status) + (stamp ? new Date(stamp).toLocaleString("en-GB", {
      timeZone, day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"
    }) : "");
    el("source").title = dataSourceLabel;
    if (viewingDate !== date) {
      viewingDate = date;
      for (const id of ["visionHistory","thicknessHistory"]) el(id).replaceChildren();
      closeThicknessLightbox();
    }
  }

  function kpis(record, parts) {
    const rolls = rollStats(record), total = parts.totalKg;
    const speed = record.needsReview ? null : record.lineSpeed;
    const diff = speed == null || !record.speedSet ? null : (speed / record.speedSet - 1) * 100;
    const ok = total && parts.goodKg * 100 >= record.goodTarget * total;
    const cards = [
      ["layers","日产正品","Good output",tons(parts.goodKg),"t",rolls.count+" 卷 · "+kgText(parts.goodKg),
        record.targetOutput ? (parts.goodKg/(record.targetOutput*10)).toFixed(1)+"%" : "--","var(--g)"],
      ["gauge","线速","Line speed",speed == null ? "--" : fmt.format(speed),"kg/h","设定 Set "+fmt.format(record.speedSet),
        diff === null ? "--" : (diff >= 0 ? "+" : "") + diff.toFixed(1)+"%","var(--b)"],
      ["circle-check","正品率","Good rate",rate(parts.goodKg,total).replace("%",""),"%","目标 Target "+record.goodTarget+"%",
        !total ? "--" : ok ? "达标 OK" : "偏低 Low",ok ? "var(--g)" : "var(--a)"],
      ...columns.slice(1,4).map(([key,cn,en,color],i) => [
        ["circle-x","recycle","droplets"][i],cn,en,fmt.format(parts[key]),"kg",(parts[key]/1000).toFixed(3)+" t",rate(parts[key],total),color])
    ];
    el("kpis").innerHTML = cards.map(([symbol,cn,en,value,unit,hint,note,color]) =>
      '<div class="kpi" style="--color:'+color+'">'+row(label(cn,en),icon(symbol))+
      '<div class="big">'+value+small(unit)+'</div>'+row(hint,bold(note),"flex")+'</div>').join("");
  }

  function spec(record, parts) {
    const target = record.targetOutput * 1000;
    const ratio = target ? parts.goodKg * 100 / target : 0;
    const delta = parts.goodKg - target;
    const info = (cn,en,value) => row('<span class="label">'+label(cn,en)+'</span>',
      '<span class="summary">'+safeText(value || "未填 / N/A")+"</span>");
    const last = shift(record,"night").reported ? "晚班 Night" : shift(record,"day").reported ? "早班 Day" : "--";
    const parsed = sizeFromSpec(record.spec);
    const specs = safeText(record.spec).replace(/(\d)\s*mm\s*[*x×]\s*(\d+(?:\.\d+)?)\s*mm/gi, "$1 × $2").split(/\/(?=RS\d)/i);
    const dims = parsed.width ? "" : small(safeText([record.width,record.thickness].filter(Boolean).join(" × ")));
    el("specPanel").innerHTML = heading("factory","生产信息","Production",small(record.needsReview ? "待核对 / Check" : last)) +
      '<div class="flex"><div class="list">'+small('日产目标 / Target · '+record.targetOutput+' t')+
      '<b class="goal">'+(delta >= 0 ? "超 " : "差 ")+tons(Math.abs(delta))+' t</b></div>'+
      '<div class="ring" style="--rate:'+clamp(ratio,0,100)+'%"><div>'+bold(ratio.toFixed(1)+"%")+small("达成")+'</div></div></div>'+
      '<div class="list">'+info("订单","Order",record.orderNo)+info("客户","Customer",record.customer)+
      info("材料","Material",record.material)+info("牵引","Traction",record.traction)+'</div>'+
      '<div class="sec">'+sub("规格","Spec",small("宽 × 厚 / mm"))+'<div class="specval">'+(specs.join("<br>")||"--")+'</div>'+dims+'</div>'+
      '<div class="sec">'+sub("产出组成","Output mix",bold(kgText(parts.totalKg)))+
      '<div class="rail mix-bar">'+columns.map(([key,,,color])=>parts[key]?'<u style="background:'+color+';width:'+rate(parts[key],parts.totalKg)+'"></u>':"").join("")+'</div>'+
      '<div class="mix">'+columns.map(([key,cn,en,color])=>row(dot(color)+cn+" "+en,bold(fmt.format(parts[key])+" "+small("kg")))).join("")+'</div></div>';
  }

  function shifts(record) {
    const day = shift(record,"day"), night = shift(record,"night");
    const max = Math.max(18000,day.goodKg,night.goodKg,record.dayTarget*1100,record.nightTarget*1100);
    const block = (s, name, symbol, color, target) => {
      if (!s.reported) return '<div class="pending">'+icon(symbol)+name+" · 待报 Pending</div>";
      const avg = s.goodRolls ? Math.round(s.average) + " kg" : "--";
      return '<div class="shift" style="--color:'+color+';--target:'+target*100000/max+'%">'+
        row('<span class="tags">'+icon(symbol)+name+'</span>',bold(tons(s.goodKg)+' t'))+
        bar(s.goodKg*100/max,color)+row(small(kgText(s.goodKg)+' · '+s.count+' 卷 / Rolls'),small('均重 '+avg))+'</div>';
    };
    const target = record.dayTarget === record.nightTarget ? record.dayTarget+" t / 班" : record.dayTarget+" / "+record.nightTarget+" t";
    const mismatch = record.productionBreakdown && record.productionBreakdown.goodKg !== day.goodKg+night.goodKg;
    el("shiftPanel").innerHTML = heading("chart-no-axes-column","班次产量","Shift output",small("目标 "+target)) +
      (mismatch ? '<div class="empty">'+icon("triangle-alert")+'班次重量待核对 / Check shift totals</div>' :
      block(day,"早班 Day","sun","var(--g)",record.dayTarget)+block(night,"晚班 Night","moon","var(--b)",record.nightTarget));
  }

  function downtime(record) {
    const title = heading("clock","停机分类","Downtime");
    if (!PetProductionMetrics.validDowntime(record.downtime) || record.downtimeUnverified) {
      el("downtimePanel").innerHTML = title + missing();
      return;
    }
    const ranked = downtimeCategories.map(({key,zh},i)=>({
      name:zh.replace(/停机$/,""), en:["Changeover","Process","Equipment","Maintenance"][i], min:record.downtime[key]||0
    })).sort((a,b)=>b.min-a.min);
    const total = ranked.reduce((s,r)=>s+r.min,0);
    let sum = 0;
    const bars = ranked.map(r=>{
      sum += r.min;
      return '<div>'+row(label(r.name,r.en),bold(r.min+" min · "+(total?Math.round(sum*100/total)+"%":"--")))+
        bar(r.min*100/(ranked[0].min||1),"var(--a)")+'</div>';
    }).join("");
    el("downtimePanel").innerHTML = heading("clock","停机分类","Downtime",'<b class="time">'+total+' min</b>')+
      '<div class="pareto">'+bars+'</div>'+small("时长 · 累计占比 / Minutes · Cumulative %");
  }

  function chart(records, target) {
    const max = Math.ceil(Math.max(40,target*1.1,...records.map(r=>getBreakdown(r).goodKg/1000))/10)*10;
    const ticks = [0,max/4,max/2,max*3/4,max].filter(v=>Math.abs(v-target)>max*.13);
    const grid = [...ticks,target].map(v=>'<span class="grid '+(v===target?"target":"")+'" style="bottom:'+v*100/max+'%">'+small(v)+'</span>').join("");
    const end = dayNumber(records.at(-1)?.date || "01");
    const byDay = new Map(records.map(r=>[dayNumber(r.date),r]));
    const bars = Array.from({length:end},(_,i)=>{
      const d=i+1, record=byDay.get(d);
      const kg = record ? getBreakdown(record).goodKg : 0;
      const caption = record ? record.date+" · "+kgText(kg) : d+" · No report";
      const active = record?.date === viewDate;
      const partial = record && (!shift(record,"day").reported || !shift(record,"night").reported);
      const show = end <= 14 || d === 1 || (d%3===0 && end-d>1) || d===end;
      const choose = record ? '<button type="button" data-day="'+safeText(record.date)+'" aria-label="'+safeText(caption)+'" aria-pressed="'+active+'"></button>' : "";
      return '<div class="'+(partial?"partial ":"")+(active?"selected":"")+'" title="'+safeText(caption)+'">'+choose+'<span>'+(show?d:"")+'</span><u style="height:'+kg/(10*max)+'%"></u></div>';
    }).join("");
    return '<div class="bars">'+grid+bars+'</div>';
  }

  function monthly(record, month) {
    const total = month.breakdown.totalKg;
    const valid = month.records.every(r=>!r.downtimeUnverified && PetProductionMetrics.validDowntime(r.downtime));
    const monthlyStops = downtimeCategories.map(c=>month.downtime[c.key]);
    const stopTotal = monthlyStops.reduce((s,v)=>s+v,0);
    const stops = valid ? '<div class="quality">'+monthlyStops.map((min,i)=>
      row(["换款","生产","设备","维保"][i],bold(fmt.format(min)+" m"),"flex")).join("")+'</div>' :
      '<span class="warn">时长异常 / Check daily reports</span>';
    el("monthPanel").innerHTML = heading("calendar-check","月度概览","Monthly",small(safeText(monthKey(record.date))))+
      '<div class="pair"><div>'+small("月正品产量 / Output")+bold("<em>"+tons(month.totalKg)+"</em>"+small("t"))+'</div>'+
      '<div>'+small("月卷数 / Rolls")+bold(fmt.format(month.rollCount)+small("卷"))+'</div></div>'+
      '<div class="list">'+row(label("日均产量","Daily avg"),bold(month.avgDailyTons.toFixed(2)+" t · "+month.days+" 天"))+
      row(label("月均线速","Avg speed"),bold(month.speedDays ? fmt.format(Math.round(month.avgLineSpeed))+" kg/h" : "--"))+'</div>'+
      '<div class="sec">'+sub("月正品率","Good rate","<strong>"+rate(month.totalKg,total)+"</strong>")+
      '<div class="quality">'+columns.slice(1).map(([key,cn,en,color])=>
        row(dot(color)+cn,bold(rate(month.breakdown[key],total)),"flex")).join("")+'</div></div>'+
      '<div class="sec">'+sub("每日正品产量","Daily output",small("目标 "+record.targetOutput+" t"))+
      chart(month.records,record.targetOutput)+'</div><div class="sec">'+sub("月度停机","Downtime",small(valid?fmt.format(stopTotal)+" min":"待核对 / Review"))+stops+'</div>';
  }

  function history(id, reports) {
    const select=el(id+"History");
    const dates = Object.keys(reports || {}).filter(d=>d!==viewDate && reports[d]).sort().reverse();
    const prior = select.value;
    select.replaceChildren(new Option("当日 · "+viewDate.slice(5),""),
      ...dates.map(d=>new Option("历史 · "+d,d,false,d===prior)));
    select.classList.toggle("history",!!select.value);
    const active = select.value || viewDate;
    const empty = el(id+"Empty");
    empty.innerHTML = icon("circle-dashed")+"<span>当日未导入 / No report</span>";
    if (dates.length) {
      const button=document.createElement("button");
      button.textContent="查看历史 / History";
      button.onclick=()=>{ select.value=dates[0]; updateQualityPanels(); };
      empty.append(button);
    }
    return reports?.[active];
  }

  function init() {
    fit();
    window.addEventListener("resize",fit);
    el("productionDay").onchange = e=>selectDate(e.target.value);
    el("latestDay").onclick = ()=>selectDate("");
    el("monthPanel").onclick = e=>{
      const button = e.target.closest("button[data-day]");
      if (button) selectDate(button.dataset.day);
    };
    el("visionHistory").onchange = el("thicknessHistory").onchange = updateQualityPanels;
    el("fullscreen").onclick = ()=>document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    document.addEventListener("click",e=>{
      if (!e.target.closest("#tools summary")) el("tools").open=false;
    });
    document.addEventListener("keydown",e=>{ if(e.key==="Escape") el("tools").open=false; });
  }

  function render(view) {
    const record = view.record;
    header(view,record);
    clock();
    el("tv").classList.toggle("reports-only",!record);
    if (!record) return;
    const parts = getBreakdown(record);
    kpis(record,parts);
    spec(record,parts);
    shifts(record);
    downtime(record);
    monthly(record,monthlyStats(view));
  }

  return {init,render,clock,history,narrow,bar};
})();
