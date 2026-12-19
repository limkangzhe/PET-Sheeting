const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const PetProductionMetrics = require('../production-metrics.js');

function dashboard() {
  const html = fs.readFileSync('index.html','utf8');
  const script = html.split('<script>').pop().split('    el("entryToggle").addEventListener')[0];
  const ctx = vm.createContext({PetProductionMetrics,PetQualityImport:{createPanelSizePersistence(){}},localStorage:{getItem(){return null}}});
  vm.runInContext(script,ctx);
  return ctx;
}

test('blank weights stop at Kg before the next numbered section',()=>{
  const app=dashboard();
  for(const [label,n] of [['Goods',1],['Reject',2],['Rej Roll',6]]){
    const row=Array(16).fill('');
    row[9]=label;
    row[13]='Kg';
    row[15]=n;
    assert.equal(app.numberAfterLabelInRows([row],label,8,13),0);
    row[11]=427;
    assert.equal(app.numberAfterLabelInRows([row],label,8,13),427);
  }
});

test('report selection rolls over at 08:00 MYT, including a genuine 31st',()=>{
  const app=dashboard();
  assert.equal(app.productionDay(new Date('2026-12-31T07:59:59+08:00')),'2026-12-30');
  assert.equal(app.productionDay(new Date('2026-12-31T08:00:00+08:00')),'2026-12-31');
  app.records=[
    {date:'2026-12-31',shifts:{day:{goodKg:42}},productionBreakdown:{goodKg:42}},
    {date:'2026-12-29',dayRollsKg:[500]},
    {date:'2026-12-30',downtime:{maintenance:720}},
  ];
  vm.runInContext('data={dailyRecords:records}',app);
  assert.equal(app.reportView('2026-12-30').date,'2026-12-30');
  const view=app.reportView('2026-12-31');
  assert.equal(view.date,'2026-12-31');
  assert.equal(app.monthlyStats(view).days,3);
});

test('empty Excel dates are not reports; history pins stay local and do not add production rows',()=>{
  const app=dashboard();
  const counter={goodKg:1,rejectKg:2,flakesKg:3,purgingKg:4,lossKg:5,badProductKg:6,totalKg:21,goodRolls:0,badRolls:0};
  app.payload={selectedDate:'2026-12-31',dailyRecords:[
    {date:'2026-12-01',dayRollsKg:[500],productionBreakdown:{goodKg:500}},
    {date:'2026-12-17',nightRollsKg:[600],productionBreakdown:{goodKg:600}},
    {date:'2026-12-18',productionBreakdown:{totalKg:0}},
    {date:'2026-12-31',shifts:{day:counter,night:counter},productionBreakdown:{totalKg:42}}
  ],qualityByDate:{'2026-08-01':{}},thicknessByDate:{'2026-08-01':{}}};
  const original=JSON.stringify(app.payload);
  const store=new Map();
  app.localStorage={setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  vm.runInContext('data=payload',app);
  const view=()=>app.reportView('2026-12-31');
  assert.equal(view().date,'2026-12-17');
  assert.equal(app.monthlyStats(view()).days,2);
  assert.equal(app.monthlyStats(view()).totalKg,1100);
  app.pinDate('2026-12-01');
  vm.runInContext('data=clone(payload)',app);
  assert.equal(view().date,'2026-12-01');
  assert.deepEqual([...store.values()],['2026-12-01']);
  app.pinDate('2026-08-01');
  assert.equal(view().date,'2026-08-01');
  assert.equal(view().record,undefined);
  assert.equal(view().qualityDates.length,1);
  app.pinDate('');
  assert.equal(view().date,'2026-12-17');
  assert.equal(store.size,0);
  assert.equal(vm.runInContext('JSON.stringify(data)',app),original);
});

test('summary keeps both reject columns, ignores crushed material and does not invent rolls',()=>{
  const app=dashboard();
  const values=[['Date','Shift','成品','不良品','边料破碎','机头料','无形损耗','不良品破碎','不合格品 Kg','合格品卷材','不合格品卷材','产量'],
    [1,'Morning',900,12,40,3,5,400,40,3,1,1000],[1,'Night',0,0,0,0,0,0,0,0,0,0]];
  const record=app.parseTotalProductionRows(values,'2026-01').get('2026-01-01');
  assert.equal(record.productionBreakdown.rejectKg,52);
  assert.equal(record.productionBreakdown.totalKg,1000);
  assert.equal(record.dayRollsKg.length,0);
  assert.equal(app.rollStats(record).count,4);
  assert.equal(PetProductionMetrics.shiftStats(record,'day').average,300);
  assert.equal(PetProductionMetrics.shiftStats(record,'night').reported,false);
});

test('daily blocks read late Rej Roll cells, and repeated shift labels need the summary',()=>{
  const app=dashboard();
  const rows=Array.from({length:60},()=>[]);
  for(const i of [3,33]){
    rows[i]=['Date',1,'Shift','Morning'];
    rows[i+1]=['Goods Roll',3,'Rej Roll',1];
    rows[i+4][9]='Goods'; rows[i+4][10]=i===3?900:1000;
    rows[i+13][9]='Rej Roll';rows[i+13][10]=40;
  }
  const book={sheets:new Map([['1',rows]])};
  assert.equal(app.parseDailyBlockRows(rows,3,'2026-01',1).record.productionBreakdown.rejectKg,40);
  assert.throws(()=>app.parseDailyWorksheets(book,'2026-01'),/班次/);
  const summary=new Map([['2026-01-01',{shifts:{day:{goodKg:900},night:{goodKg:1000}}}]]);
  const r=app.parseDailyWorksheets(book,'2026-01',summary).get('2026-01-01');
  assert.equal(app.rollStats(r).nightKg,1000);
  assert.equal(r.productionBreakdown.rejectKg,80);
  assert.equal(r.downtimeUnverified,true);
});

test('Feishu uncached summary links identify repeated labels without executing formulas',()=>{
  const app=dashboard();
  const decoded=[];
  app.parseWorksheet('<row r="2"><c r="D2"><f>&#39;5&#39;!L8</f></c></row>',[],decoded);
  assert.equal(decoded[1][3],"'5'!L8");
  const summary=[['..+','Shift','ID','成品','不良品','边料破碎','机头料','无形损耗','不良品破碎','不合格品Kg','合格品卷材','不合格品卷材','产量'],
    ['5','Morning'],['5','Night']];
  const rows=Array.from({length:60},()=>[]);
  const refs=[];
  for (const [idx,offset,weight] of [[1,0,900],[2,30,1200]]) {
    rows[offset+3]=['Date',5,'Shift','Morning'];
    rows[offset+4][10]='Goods Roll';
    rows[offset+4][13]=3;
    rows[offset+7][9]='Goods';
    rows[offset+7][11]=weight;
    rows[offset+8][9]='Reject';
    rows[offset+8][11]=10;
    refs[idx]=[];
    for(const [col,ref] of [[3,'L'+(8+offset)],[4,'L'+(9+offset)],[10,'N'+(5+offset)]]) {
      refs[idx][col]="'5'!"+ref;
    }
  }
  const sheets=new Map([['总产量',summary],['5',rows]]);
  const total=app.productionSummary({sheets,summaryRefs:refs},'2026-12');
  const r=app.parseDailyWorksheets({sheets},'2026-12',total).get('2026-12-05');
  assert.equal(r.shifts.night.goodKg,1200);
  assert.equal(total.get(r.date).shifts.day.totalKg,910);
  rows[37][11]=900;
  assert.throws(()=>app.parseDailyWorksheets({sheets},'2026-12',app.productionSummary({sheets,summaryRefs:refs},'2026-12')),/班次/);
  rows[37][11]=1200;
  for(const formula of ["'4'!L38","SUM('5'!L38)","'[file]5'!L38"]) {
    refs[2][3]=formula;
    assert.throws(()=>app.parseDailyWorksheets({sheets},'2026-12',app.productionSummary({sheets,summaryRefs:refs},'2026-12')),/班次/);
  }
});

test('preview and confirmation retain complete days missing a shift in an older Excel export',()=>{
  const app=dashboard();
  const day={goodKg:900}, night={goodKg:1200};
  const complete={date:'2026-12-05',shifts:{day,night}};
  const partial={date:complete.date,shifts:{day}};
  const next={...complete,date:'2026-12-06'};
  const result=app.planProductionImport([complete],[partial,next]);
  assert.deepEqual([...result.records],[complete,next]);
  assert.deepEqual([...result.accepted],[next]);
  assert.match(result.skipped.join(),/12-05.*晚班/);
  assert.equal(app.planProductionImport([complete],[partial]).accepted.length,0);
  assert.equal(app.planProductionImport([partial],[complete]).records[0],complete);
});

test('hourly fallback rejects impossible single-shift downtime',()=>{
  const app=dashboard();
  const record=app.createParsedRecord('2026-01-01');
  record.shifts={day:{goodKg:900}};
  const book=new Map([[record.date,record]]);
  assert.throws(()=>app.mergeDowntimeRows(book,[['Date','Shift','Changeover','Production','Equipment','Maintenance'],
    [1,'Morning',13,0,0,0]],'2026-01'),/停机/);
});

test('missing summary counts use daily counts; conflicting counts stop import',()=>{
  const app=dashboard();
  const daily={goodKg:900,goodRolls:3,badRolls:1,totalKg:950};
  const blank={...daily,goodRolls:0,badRolls:0};
  assert.equal(app.reconcileShift('test',blank,daily).goodRolls,3);
  assert.throws(()=>app.reconcileShift('test',{...daily,goodRolls:4},daily),/卷数/);
});

test('protect existing reports from an older JSON backup, except explicit quality imports',()=>{
  const app=dashboard();
  assert.equal(app.mergeReports({d:5},{d:17},{}).d,17);
  assert.equal(app.mergeReports({d:5},{d:17},{d:21}).d,21);
});

test('readers choose the freshest valid report independent of delivery order',async()=>{
  const app=dashboard();
  app.syncedDataUrls=()=>['raw','pages'];
  app.gitBlobSha=async raw=>JSON.parse(raw).source;
  app.AbortSignal=AbortSignal;
  for(const newer of ['raw','pages']){
    app.fetch=async source=>({ok:true,text:async()=>JSON.stringify({
      source, syncedAt:source===newer?'2026-01-02':'2026-01-01', dailyRecords:[{date:'2026-01-01'}]
    })});
    const report=await app.fetchSyncedPayload();
    assert.equal(report.source,newer);
    assert.equal(report.cloudSha,newer);
  }
  app.fetch=async source=>({ok:true,text:async()=>JSON.stringify({
    source, syncedAt:'2026-01-01', dailyRecords:source==='pages'?[{date:'2026-01-01'}]:[]
  })});
  assert.equal((await app.fetchSyncedPayload()).source,'pages');
});
