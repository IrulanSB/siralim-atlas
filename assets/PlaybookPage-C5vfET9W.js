import{aF as yt,j as e,T as Ue,al as kt,aZ as bn,u as q,ak as Ba,a_ as ta,aE as sa,a$ as Fe,b0 as vt,b1 as jt,k as Un,b2 as Ea,aa as Aa,p as Ma,l as Ra,y as Ln,b3 as cn,ar as wt,as as ia,aW as Nt,at as oa,f as Ua,b4 as Oe,b5 as zt,s as St,E as $t,b6 as It,Q as Ct,a3 as Pt,h as La,g as u,N as On,b7 as Tt,b8 as Bt,aG as Et,aH as At,aJ as Mt,aL as Rt,aK as Ut,b9 as la,ba as jn,D as Lt,B as pa,K as Ot,J as Oa,b as Ft,d as Dt,aO as Ht,bb as Gt,bc as qt,bd as _t,be as ra,bf as Kt,bg as Fa,bh as Da,bi as Wt,bj as Jt,bk as Vt,bl as Yt,bm as wn,bn as da,bo as ca,bp as ma,a2 as Ha,F as mn,bq as ha,R as An,au as Ye,br as Xt,bs as Qt,ah as dn,aD as Zt,aR as ba,aS as Nn,bt as xa,bu as zn,bv as ga,bw as Ga,bx as Xe,by as hn,I as es,bz as ua,V as fa,aV as ns,M as ya,aC as as,w as ts,bA as ka,bB as ss,_ as is,bC as os,bD as ls,L as Sn,bE as va,bF as ps,bG as rs,bH as ds,bI as ja,bJ as cs,Y as ms,bK as hs,bL as bs,bM as xs,bN as wa,aU as Na,O as gs,bO as us,C as za,bP as Sa,bQ as fs,bR as ys}from"./index-D2NQ_rWs.js";import{M as $a,C as ks,L as vs}from"./map-pin-D1jxjxhg.js";import{P as js}from"./Motion-qV3rhWPJ.js";import{e as ws,f as Re}from"./evaluate-D0lIpVKq.js";import{b as Ns}from"./benchmarkLadder-CUv8wvst.js";import{O as zs,D as Ss}from"./optimizerPresets-Dl9yi3Ke.js";import{B as $s}from"./BuildWorkspaceNav-DL23iipb.js";import{A as Is}from"./arrow-left-D30NHcQ4.js";import{L as Cs}from"./list-checks-DVPA7nCh.js";import{P as Ia}from"./printer-C6HIg2Kz.js";import{C as Ps}from"./chevron-left-Twe23rKM.js";import"./trace-X8JdAdC3.js";const $n=1e-6,Ts=74;function In(a,o=Ts){let i=o;return a.pageSize==="letter"&&(i*=.93),a.margins==="narrow"&&(i*=1.05),Math.round(i*100)/100}function Bs(a,o,i){let t=0;for(let n=o;n<i;n+=1)t+=a[n]??0;return t}function Cn(a,o){const i=Math.max(1,o),t=[],n={current:null,remaining:i,pageInSection:0};for(const c of a){const I=c.blocks.filter(h=>h.kind==="atomic"||h.rowUnits.length>0);if(I.length===0)continue;n.current=null,n.remaining=i,n.pageInSection=0;const x=()=>{n.current&&n.current.blocks.length>0&&t.push(n.current),n.current=null,n.remaining=i},w=()=>{n.pageInSection+=1;const h={key:`${c.sectionId}-${n.pageInSection}`,sectionId:c.sectionId,kind:c.kind,pageInSection:n.pageInSection,continued:n.pageInSection>1,blocks:[]};return n.current=h,n.remaining=i,h},j=()=>n.current??w(),r=()=>n.current;for(let h=0;h<I.length;h+=1){const m=I[h],O=r();if(m.breakBefore&&O&&O.blocks.length>0&&x(),m.kind==="atomic"){const Q=r();Q&&Q.blocks.length>0&&m.units>n.remaining+$n&&x();const he=j();he.blocks.push({blockId:m.id,continued:!1,startsPage:he.blocks.length===0}),n.remaining-=m.units;continue}const xe=m.rowUnits,U=xe.length;let B=0,ee=!1;for(;B<U;){let Q=r()??w();if(Q.blocks.length>0){const ge=Math.max(1,Math.min(m.minRows??1,U-B));m.headerUnits+Bs(xe,B,B+ge)>n.remaining+$n&&(x(),Q=w())}const _=Q.blocks.length===0?i-m.headerUnits:n.remaining-m.headerUnits,de=B;let le=0;for(;B<U;){const ge=xe[B];if(B===de){le+=ge,B+=1;continue}if(le+ge>_+$n)break;le+=ge,B+=1}Q.blocks.push({blockId:m.id,rowStart:de,rowEnd:B,continued:ee,startsPage:Q.blocks.length===0}),n.remaining-=m.headerUnits+le,ee=!0,B<U&&x()}}x()}const l=[];return t.forEach((c,I)=>{const x=I+1,w=l[l.length-1];if(w&&w.sectionId===c.sectionId){w.endPage=x,w.pageCount+=1;return}const j=a.find(r=>r.sectionId===c.sectionId);l.push({sectionId:c.sectionId,label:(j==null?void 0:j.tocLabel)??c.sectionId,page:x,endPage:x,pageCount:1})}),{pages:t,toc:l}}function Es(a,o,i){return i<=1?a:`${a} (${o}/${i})`}function As(a,o=480){const i=String(a??"").replace(/\r\n?/g,`
`).trim();if(!i)return[];const t=Math.max(80,Math.floor(o)),n=[];for(const l of i.split(/\n{2,}/)){let c=l.trim();if(c){for(;c.length>t;){let I=c.lastIndexOf(`
`,t);I<t*.4&&(I=c.lastIndexOf(" ",t)),I<t*.4&&(I=t);const x=c.slice(0,I).trim();x&&n.push(x),c=c.slice(I).trim()}c&&n.push(c)}}return n.length>0?n:[i]}function Pn(a,o){const i=a.replace(/\s+/g," ").trim();return i?Math.max(1,Math.ceil(i.length/Math.max(20,o))):0}function Ms(a,o={}){const i=new Set(o.fullWidthKeys??["setup","turnOrder","macros"]),t=o.maxChars??480,n=[],l=x=>{n.push({kind:"full",items:[x],units:1.1+Pn(x.text,100)*.62})},c=x=>{const w=x.length===1?1.1+Pn(x[0].text,100)*.62:1.1+Math.max(...x.map(j=>Pn(j.text,48)))*.62;n.push({kind:"pair",items:x,units:w})};let I=null;for(const x of a){const w=As(x.text,t);if(w.length===0)continue;if(i.has(x.key)||w.length>1){I&&(c([I]),I=null),w.forEach((r,h)=>{l({key:`${x.key}-${h+1}`,noteKey:x.key,label:x.label,text:r,continued:h>0})});continue}const j={key:`${x.key}-1`,noteKey:x.key,label:x.label,text:w[0],continued:!1};I?(c([I,j]),I=null):I=j}return I&&c([I]),{rows:n,rowUnits:n.map(x=>x.units)}}const Rs=[{id:"html",label:"HTML",description:"Standalone printable sheet with inline styles.",extension:".playbook.html",actionLabel:"Download HTML"},{id:"markdown",label:"Markdown",description:"Portable Markdown for notes, forums or printing.",extension:".playbook.md",actionLabel:"Download Markdown"},{id:"build-json",label:"Build JSON",description:"Build snapshot only.",extension:".atlas.json",actionLabel:"Download Build JSON"},{id:"playbook-bundle",label:"Playbook bundle",description:"Build plus Playbook config and snapshot.",extension:".playbook.json",actionLabel:"Download bundle"}];function nn(a){return String(a??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function Mn(a){return a==="letter"}function Us(a,o){const i=Mn(a),t=i?"8.5in":"210mm",n=i?"11in":"297mm",l=o==="narrow"?"9mm":"12mm";return[`@page { size: ${i?"letter":"A4"} portrait; margin: 0; }`,`.playbook-page.pb-standalone { --pb-paper-w: ${t}; --pb-paper-h: ${n}; --pb-pad-x: ${l}; --pb-pad-y: ${l}; background: #fff; color: #1f1b17; min-height: 0; }`,".playbook-page.pb-standalone .plan-sheet-wrap { max-width: none; margin: 0; padding: 0; }",`.playbook-page.pb-standalone .plan-doc.plan-page-sheet { width: ${t}; min-height: ${n}; height: auto; max-height: none; overflow: visible; padding: ${l} ${l}; margin: 0 auto; box-shadow: none; border: 0; border-radius: 0; }`,"@media print { .playbook-page.pb-standalone .plan-doc.plan-page-sheet { margin: 0 !important; break-after: page; page-break-after: always; } .playbook-page.pb-standalone .plan-doc.plan-page-sheet:last-of-type { break-after: auto; page-break-after: auto; } }",".playbook-page.pb-standalone .sprite img { display: none; }",".playbook-page.pb-standalone .sprite::after { content: '✦'; font-size: 0.9em; color: #7d5e22; }",".playbook-page.pb-standalone .pb-sheet-toggle, .playbook-page.pb-standalone .pb-screen-only, .playbook-page.pb-standalone .pb-notes-editor { display: none !important; }",".pb-sheet.pb-page { break-after: page; }"].join(`
`)}function Ls(a){const o=["playbook-page","pb-standalone",Mn(a.pageSize)?"pb-letter":"pb-a4",a.margins==="narrow"?"pb-narrow":"pb-margins-standard",a.colorMode==="ink"?"pb-ink":"pb-color",a.printTicks?"is-print-ticks":""].filter(Boolean).join(" "),i=[a.capturedAt?`<meta name="playbook-snapshot-captured" content="${nn(a.capturedAt)}">`:"",a.buildUpdatedAt?`<meta name="playbook-build-updated" content="${nn(a.buildUpdatedAt)}">`:"",`<meta name="playbook-page-size" content="${Mn(a.pageSize)?"letter":"a4"}">`,`<meta name="playbook-margins" content="${nn(a.margins)}">`,`<meta name="playbook-style" content="${nn(a.colorMode)}">`].filter(Boolean).join(`
`),t=[':root { --font-sans: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif; --font-display: "Cinzel", Georgia, "Times New Roman", serif; --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }',"html, body { margin: 0; padding: 0; background: #e9e4d9; }","body { font-family: var(--font-sans); }","@media print { html, body { background: #fff !important; } }",".playbook-page.pb-standalone { padding: 0; }",".pb-screen-only { display: none !important; }"].join(`
`),n=Us(a.pageSize,a.margins),l=a.bodyHtml.replace(/<img\b[^>]*>/gi,"");return`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${nn(a.title)}</title>
${i}
<style>
${t}
${a.css}
${n}
</style>
</head>
<body>
<div class="${o}">
${l}
</div>
</body>
</html>
`}function qa(a){const o=a.artifact;return!!o.typeId||o.tier!==1||o.extraUpgrade||o.spellSlotId!=null||o.statSlots.some(Boolean)||o.trickSlots.some(Boolean)||a.artifactTraitId!=null}function _a(a){const o=a.nether;return o.enabled||o.rarity!==0||o.traitIds.some(Boolean)||o.spellIds.some(Boolean)||o.extraGemSlots!==0||!!o.note.trim()}function Os(a){return a.gems.some(o=>o.spellId!=null||o.tier!==1||o.propertyIds.some(Boolean))}function Fs(a){return a.meta.sourceRegistry??a.rules.sourceRegistry??a.rules.meta.sources??[]}function Tn({label:a,name:o,text:i,warn:t,muted:n=!1}){return e.jsxs("div",{className:`plan-trait${n?" is-muted":""}`,children:[e.jsxs("div",{className:"plan-trait-head",children:[e.jsx("span",{className:"plan-trait-tag",children:a}),e.jsx("strong",{className:"plan-trait-name",children:o}),t&&e.jsx("span",{className:"mini-tag mini-red",children:t})]}),i&&e.jsx("p",{className:"plan-trait-text",children:i})]})}function Ds({slot:a,slotIndex:o,build:i,data:t,index:n}){const l=a.creatureId?n.creatureById.get(a.creatureId)??null:null,c=a.fusionId?n.creatureById.get(a.fusionId)??null:null,I=Un(a,n)||"",x=Ea(a,n),w=x?n.traitById.get(x)??null:null,j=Aa(a,n),r=j?n.traitById.get(j)??null:null,h=a.artifactTraitId?n.traitById.get(a.artifactTraitId)??null:null,m=Ma(t),O=m.statSlotTiers,xe=m.trickSlotTiers,U=a.artifact,B=U.typeId?n.artifactTypeById.get(U.typeId)??null:null,ee=U.spellSlotId?n.spellById.get(U.spellSlotId)??null:null,Q=qa(a),he=wt(U.tier,U.extraUpgrade,t),_=a.nether,de=_.traitIds.filter(L=>!!L),le=_.spellIds.filter(L=>!!L),ge=_a(a),pe=ia(U.tier,U.extraUpgrade,t),ae=Os(a),A=Nt(a,t,n,i,o),X=(l==null?void 0:l.baseStats)??null,je=(c==null?void 0:c.baseStats)??null,H=Ra(a,n),ne=!!(X&&je),S=[["Health","health"],["Attack","attack"],["Intelligence","intelligence"],["Defense","defense"],["Speed","speed"],["Total","total"]],Y=X?{Health:X.health,Attack:X.attack,Intelligence:X.intelligence,Defense:X.defense,Speed:X.speed,Total:X.total}:null;return e.jsxs("article",{className:"plan-slot","data-slot":o+1,children:[e.jsxs("div",{className:"plan-slot-head",children:[e.jsxs("div",{className:"plan-slot-no",children:["Slot ",o+1]}),l&&e.jsx(Ln,{name:l.name,sprite:l.sprite,klass:I||l.klass,size:"md"}),e.jsxs("div",{className:"plan-slot-id",children:[e.jsx("h3",{children:l?l.name:a.creatureId?"Unknown creature":"No creature chosen"}),l?e.jsxs("div",{className:"plan-slot-tags",children:[e.jsx(cn,{klass:I||void 0}),c&&c.klass&&c.klass!==l.klass&&e.jsxs("span",{className:"mini-tag mini-gold",children:["class from fusion: ",c.name]}),e.jsxs("span",{children:[l.race," race"]}),e.jsx("span",{"aria-hidden":"true",children:"·"}),e.jsxs("span",{children:[l.family," family"]}),l.isNew2_0&&e.jsx("span",{className:"mini-tag mini-gold",children:"New in 2.0"})]}):a.creatureId?e.jsxs("p",{className:"plan-error-line",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," Creature id “",a.creatureId,"” is not in this data snapshot."]}):e.jsx("p",{className:"plan-muted-line",children:"No creature assigned to this slot yet."})]})]}),l&&(H?e.jsxs("div",{className:"pb-stat-block",children:[e.jsx("span",{className:"plan-label",children:ne?"Fused base stats (effective)":"Base stats"}),e.jsx("dl",{className:"plan-stats","aria-label":`${l.name} ${ne?"fused ":""}base stats`,children:S.map(([L,K])=>{const F=H[K],ce=Y==null?void 0:Y[L];return e.jsxs("div",{className:L==="Total"?"is-total":void 0,children:[e.jsx("dt",{children:L}),e.jsx("dd",{children:ne&&ce!=null&&ce!==F?e.jsxs(e.Fragment,{children:[e.jsx("span",{className:"pb-stat-base",children:q(ce)}),e.jsx("span",{className:"pb-stat-arrow","aria-hidden":"true",children:" → "}),e.jsx("strong",{children:q(F)})]}):q(F)})]},L)})})]}):e.jsx("p",{className:"plan-muted-line",children:"Base stats are not documented for this creature in the 2.0 snapshot."})),e.jsxs("div",{className:"plan-fusion",children:[e.jsx("span",{className:"plan-label",children:"Fusion partner"}),a.fusionId?c?e.jsxs("div",{className:"plan-fusion-body",children:[e.jsxs("div",{className:"plan-fusion-main",children:[e.jsx("strong",{children:c.name})," ",e.jsxs("span",{className:"plan-muted-inline",children:[c.klass," · ",c.race," race · ",c.family," family"]})]}),e.jsxs("div",{className:"plan-fusion-trait",children:[e.jsx("span",{className:"plan-trait-tag",children:"Fused trait"}),r?e.jsxs("span",{children:[e.jsx("strong",{children:r.name})," — ",r.text]}):c.traitName?e.jsx("span",{children:e.jsx("strong",{children:c.traitName})}):e.jsx("em",{children:"Unknown trait"})]})]}):e.jsxs("p",{className:"plan-error-line",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," Fusion partner id “",a.fusionId,"” is not in this data snapshot."]}):e.jsx("span",{className:"plan-muted-inline",children:"None planned — unfused."})]}),(x||a.artifactTraitId||de.length>0)&&e.jsxs("div",{className:"plan-traits",children:[x&&e.jsx(Tn,{label:"Innate trait",name:w?w.name:"Unknown trait",text:w?w.text:"This trait is not in the current data snapshot.",warn:w?void 0:"Missing from snapshot"}),a.artifactTraitId&&e.jsx(Tn,{label:"Artifact trait",name:h?h.name:"Unknown trait",text:h?h.text:"This trait is not in the current data snapshot.",warn:h&&U.tier<m.artifactTraitTier?`Needs Artifact tier ${m.artifactTraitTier}`:h?void 0:"Missing from snapshot"}),de.map((L,K)=>{const F=n.traitById.get(L);return e.jsx(Tn,{label:"Nether Stone trait",name:F?F.name:"Unknown trait",text:F?F.text:"This trait is not in the current data snapshot.",warn:_.enabled?F?void 0:"Missing from snapshot":"Nether Slot not enabled"},`${L}-${K}`)})]}),e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h4",{children:"Artifact"}),Q&&e.jsxs("span",{className:"plan-panel-meta",children:[B?B.name:U.typeId?"Unknown type":"No type chosen"," · Tier ",U.tier,U.extraUpgrade?" + extra upgrade":""," · ",q(he.total)," Brimstone"]})]}),Q?e.jsxs(e.Fragment,{children:[B?e.jsxs("p",{className:"plan-prose",children:[e.jsx("strong",{children:B.name})," — base stat ",e.jsx("strong",{children:B.stat})," · Spell Slot trigger: ",e.jsx("strong",{children:B.trigger})," (",B.proc,"% chance)",U.extraUpgrade?" · extra post-50 upgrade owned":"","."," ",e.jsx("span",{className:"plan-muted-inline",children:B.note})]}):U.typeId?e.jsxs("p",{className:"plan-error-line",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," Unknown Artifact type entry (",U.typeId,")."]}):e.jsxs("p",{className:"plan-warn-line",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," No Artifact type chosen, so the base stat and Spell Slot trigger are undefined."]}),e.jsxs("p",{className:"plan-cost-line",children:["Cost: ",e.jsxs("strong",{children:[q(he.total)," Brimstone"]})," ",e.jsxs("span",{className:"plan-muted-inline",children:["(",q(he.tierCost)," craft + tier upgrades",he.extraUpgrade?` + ${q(he.extraUpgrade)} extra upgrade`:"",")"]})]}),U.extraUpgrade&&!ia(U.tier,U.extraUpgrade,t)&&e.jsxs("p",{className:"plan-error-line",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," The extra upgrade requires Artifact tier ",m.netherTier," (currently tier ",U.tier,")."]}),e.jsxs("div",{className:"plan-mat-list",children:[U.statSlots.map((L,K)=>{const F=L?n.artModById.get(L)??null:null,ce=O[K]??O[O.length-1]??3,d=!oa({tier:ce,requiresExtraUpgrade:!1},U.tier,U.extraUpgrade);return e.jsxs("div",{className:`plan-mat${L?"":" is-empty"}${L&&d?" is-locked":""}`,children:[e.jsxs("span",{className:"plan-mat-slot",children:["Stat Slot ",Fe(K+1)," ",e.jsxs("em",{children:["tier ",ce]})]}),L?F?e.jsxs("div",{className:"plan-mat-body",children:[e.jsxs("div",{className:"plan-mat-main",children:[e.jsx("strong",{children:F.name})," ",e.jsxs("span",{className:"plan-muted-inline",children:["material: ",F.materialName]})]}),F.text&&e.jsx("p",{className:"plan-mat-text",children:F.text}),d&&e.jsxs("span",{className:"mini-tag mini-red",children:["Locked below tier ",ce]})]}):e.jsx("span",{className:"plan-error-line",children:"Unknown material entry"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})]},`stat-${K}`)}),U.trickSlots.map((L,K)=>{const F=L?n.artModById.get(L)??null:null,ce=xe[K]??xe[xe.length-1]??5,d=!oa({tier:ce,requiresExtraUpgrade:!1},U.tier,U.extraUpgrade);return e.jsxs("div",{className:`plan-mat${L?"":" is-empty"}${L&&d?" is-locked":""}`,children:[e.jsxs("span",{className:"plan-mat-slot",children:["Trick Slot ",Fe(K+1)," ",e.jsxs("em",{children:["tier ",ce]})]}),L?F?e.jsxs("div",{className:"plan-mat-body",children:[e.jsxs("div",{className:"plan-mat-main",children:[e.jsx("strong",{children:F.name})," ",e.jsxs("span",{className:"plan-muted-inline",children:["material: ",F.materialName]})]}),F.text&&e.jsx("p",{className:"plan-mat-text",children:F.text}),d&&e.jsxs("span",{className:"mini-tag mini-red",children:["Locked below tier ",ce]})]}):e.jsx("span",{className:"plan-error-line",children:"Unknown material entry"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})]},`trick-${K}`)}),e.jsxs("div",{className:`plan-mat${a.artifactTraitId?"":" is-empty"}${a.artifactTraitId&&U.tier<m.artifactTraitTier?" is-locked":""}`,children:[e.jsxs("span",{className:"plan-mat-slot",children:["Trait Slot ",e.jsxs("em",{children:["tier ",m.artifactTraitTier]})]}),a.artifactTraitId?h?e.jsxs("div",{className:"plan-mat-body",children:[e.jsxs("div",{className:"plan-mat-main",children:[e.jsx("strong",{children:h.name})," ",e.jsxs("span",{className:"plan-muted-inline",children:["trait material: ",h.materialName]})]}),U.tier<m.artifactTraitTier&&e.jsxs("span",{className:"mini-tag mini-red",children:["Locked below tier ",m.artifactTraitTier]})]}):e.jsx("span",{className:"plan-error-line",children:"Unknown trait entry"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})]}),e.jsxs("div",{className:`plan-mat${U.spellSlotId?"":" is-empty"}${U.spellSlotId&&U.tier<m.artifactSpellTier?" is-locked":""}`,children:[e.jsxs("span",{className:"plan-mat-slot",children:["Spell Slot ",e.jsxs("em",{children:["tier ",m.artifactSpellTier]})]}),U.spellSlotId?ee?e.jsxs("div",{className:"plan-mat-body",children:[e.jsxs("div",{className:"plan-mat-main",children:[e.jsx("strong",{children:ee.name})," ",e.jsx(cn,{klass:ee.klass,muted:!0})," ",e.jsx("span",{className:"plan-muted-inline",children:ee.charges!=null?`${ee.charges} charges`:"charges —"})]}),e.jsx("p",{className:"plan-mat-text",children:ee.text}),U.tier<m.artifactSpellTier&&e.jsxs("span",{className:"mini-tag mini-red",children:["Locked below tier ",m.artifactSpellTier]})]}):e.jsx("span",{className:"plan-error-line",children:"Unknown spell entry"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})]})]})]}):e.jsx("p",{className:"plan-none",children:"No Artifact planned."})]}),ge&&e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h4",{children:"Nether Stone blueprint"}),e.jsxs("span",{className:`plan-panel-meta${_.enabled?"":" is-warn"}`,children:[_.enabled?"Nether Slot enabled":"Nether Slot not enabled",pe?"":` · needs Artifact tier ${m.netherTier}${m.netherRequiresExtraUpgrade?" + extra upgrade":""}`]})]}),e.jsxs("dl",{className:"plan-kv-list",children:[e.jsxs("div",{children:[e.jsx("dt",{children:"Rarity budget"}),e.jsx("dd",{children:q(_.rarity)})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Traits"}),e.jsx("dd",{children:de.length?de.map(L=>{var K;return((K=n.traitById.get(L))==null?void 0:K.name)??"Unknown trait"}).join(", "):"None"})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Spells"}),e.jsx("dd",{children:le.length?le.map(L=>{var K;return((K=n.spellById.get(L))==null?void 0:K.name)??"Unknown spell"}).join(", "):"None"})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Extra Spell Gem slots"}),e.jsx("dd",{children:_.extraGemSlots})]}),_.note.trim()&&e.jsxs("div",{children:[e.jsx("dt",{children:"Note"}),e.jsx("dd",{children:_.note})]})]}),e.jsxs("p",{className:"plan-rule-note",children:["Nether Stones are random rolls — this records a target blueprint only. Up to ",t.rules.netherStoneRules.maxTraits," traits and ",t.rules.netherStoneRules.maxSpells," spells; the Nether Slot needs Artifact tier ",m.netherTier,m.netherRequiresExtraUpgrade?" plus the extra upgrade":"","."]})]}),e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h4",{children:"Spell Gems"}),e.jsxs("span",{className:"plan-panel-meta",children:[A," slot",A===1?"":"s"," available · ",a.gems.length," listed"]})]}),ae?e.jsx("div",{className:"plan-table-wrap",children:e.jsxs("table",{className:"plan-table plan-gem-table",children:[e.jsx("thead",{children:e.jsxs("tr",{children:[e.jsx("th",{scope:"col",children:"#"}),e.jsx("th",{scope:"col",children:"Spell"}),e.jsx("th",{scope:"col",children:"Class"}),e.jsx("th",{scope:"col",children:"Charges"}),e.jsx("th",{scope:"col",children:"Tier"}),e.jsx("th",{scope:"col",children:"Properties"})]})}),e.jsx("tbody",{children:a.gems.map((L,K)=>{const F=L.spellId?n.spellById.get(L.spellId)??null:null,ce=L.propertyIds.filter(d=>!!d).map(d=>n.gemPropById.get(d)??null);return e.jsxs("tr",{children:[e.jsx("td",{className:"plan-num",children:K+1}),e.jsx("td",{children:L.spellId?F?e.jsxs(e.Fragment,{children:[e.jsx("strong",{children:F.name}),F.isNew2_0&&e.jsxs(e.Fragment,{children:[" ",e.jsx("span",{className:"mini-tag mini-gold",children:"New in 2.0"})]})]}):e.jsx("em",{children:"Unknown spell"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})}),e.jsx("td",{children:F?e.jsx(cn,{klass:F.klass,muted:!0}):"—"}),e.jsx("td",{className:"plan-num",children:F&&F.charges!=null?q(F.charges):"—"}),e.jsx("td",{className:"plan-num",children:L.tier}),e.jsx("td",{children:ce.length?ce.map((d,v)=>e.jsxs("div",{children:[d?d.name:e.jsx("em",{children:"Unknown property"}),d!=null&&d.text?e.jsxs("span",{className:"sr-only",children:[" — ",d.text]}):null]},v)):"—"})]},K)})})]})}):e.jsx("p",{className:"plan-none",children:"No Spell Gems planned."})]}),a.notes.trim()&&e.jsxs("p",{className:"plan-slot-notes",children:[e.jsx("strong",{children:"Slot commentary:"})," ",a.notes]})]})}function Hs({slot:a,slotIndex:o,data:i,index:t}){var je;const n=a.creatureId?t.creatureById.get(a.creatureId)??null:null,l=a.fusionId?t.creatureById.get(a.fusionId)??null:null,c=Un(a,t)||"",I=Ea(a,t),x=I?t.traitById.get(I)??null:null,w=Aa(a,t),j=w?t.traitById.get(w)??null:null,r=a.artifactTraitId?t.traitById.get(a.artifactTraitId)??null:null,h=Ma(i),m=a.artifact,O=m.typeId?t.artifactTypeById.get(m.typeId)??null:null,xe=m.spellSlotId?t.spellById.get(m.spellSlotId)??null:null,U=qa(a),B=(n==null?void 0:n.baseStats)??null,ee=(l==null?void 0:l.baseStats)??null,Q=Ra(a,t),he=!!(B&&ee),_=a.nether,de=_.traitIds.filter(H=>!!H),le=_.spellIds.filter(H=>!!H),ge=_a(a),pe=a.gems.map((H,ne)=>{const S=H.spellId?t.spellById.get(H.spellId)??null:null,Y=H.propertyIds.filter(F=>!!F).map(F=>{var ce;return((ce=t.gemPropById.get(F))==null?void 0:ce.name)??"Unknown property"});if(!H.spellId&&H.tier===1&&Y.length===0)return null;const L=H.spellId?(S==null?void 0:S.name)??"Unknown spell":"Empty spell",K=Y.length?` · ${Y.join(", ")}`:"";return{gi:ne,text:`Gem ${ne+1}: ${L} (T${H.tier}${K})`}}).filter(H=>!!H),ae=[];if(x&&ae.push(`Innate ${x.name}`),j&&ae.push(`Fused ${j.name}`),a.artifactTraitId){const H=m.tier<h.artifactTraitTier?` (needs T${h.artifactTraitTier})`:"";ae.push(`Artifact ${(r==null?void 0:r.name)??"Unknown trait"}${H}`)}for(const H of de)ae.push(`Nether ${((je=t.traitById.get(H))==null?void 0:je.name)??"Unknown trait"}`);const A=[];if(U){const H=(O==null?void 0:O.name)??(m.typeId?"Unknown type":"Artifact");A.push(`${H} T${m.tier}/${h.maxTier}${m.extraUpgrade?" + extra":""}`);const ne=m.statSlots.map((Y,L)=>{var K;return Y?`${((K=t.artModById.get(Y))==null?void 0:K.name)??"Unknown material"} (Stat ${Fe(L+1)})`:null}).filter(Y=>!!Y),S=m.trickSlots.map((Y,L)=>{var K;return Y?`${((K=t.artModById.get(Y))==null?void 0:K.name)??"Unknown material"} (Trick ${Fe(L+1)})`:null}).filter(Y=>!!Y);if(ne.length&&A.push(ne.join(", ")),S.length&&A.push(S.join(", ")),a.artifactTraitId&&A.push(`Trait: ${(r==null?void 0:r.name)??"Unknown trait"}`),xe){const Y=m.tier<h.artifactSpellTier?` (needs T${h.artifactSpellTier})`:"";A.push(`Spell: ${xe.name}${Y}`)}m.typeId||A.push("No type chosen")}const X=[];return ge&&(X.push(_.enabled?"enabled":"slot off"),de.length&&X.push(`Traits: ${de.map(H=>{var ne;return((ne=t.traitById.get(H))==null?void 0:ne.name)??"Unknown"}).join(", ")}`),le.length&&X.push(`Spells: ${le.map(H=>{var ne;return((ne=t.spellById.get(H))==null?void 0:ne.name)??"Unknown"}).join(", ")}`),_.extraGemSlots>0&&X.push(`+${_.extraGemSlots} gem slot${_.extraGemSlots===1?"":"s"}`),_.note.trim()&&X.push(_.note.trim())),e.jsxs("article",{className:"pb-compact-slot","data-slot":o+1,children:[e.jsxs("header",{className:"pb-compact-slot-head",children:[e.jsxs("span",{className:"pb-slot-index",children:["Slot ",o+1]}),n&&e.jsx(Ln,{name:n.name,sprite:n.sprite,klass:c||n.klass,size:"sm"}),e.jsxs("div",{className:"pb-compact-slot-title",children:[e.jsxs("h3",{children:[n?n.name:a.creatureId?"Unknown creature":"No creature chosen",l&&e.jsxs(e.Fragment,{children:[" ",e.jsx("span",{className:"pb-fusion-plus",children:"+"})," ",l.name]})]}),e.jsxs("div",{className:"pb-compact-tags",children:[n&&e.jsx(cn,{klass:c||void 0}),n&&e.jsxs("span",{children:[n.race," race · ",n.family," family"]}),l&&l.klass&&l.klass!==(n==null?void 0:n.klass)&&e.jsxs("span",{className:"mini-tag mini-gold",children:["class from fusion: ",l.name]}),a.fusionId&&!l&&e.jsx("span",{className:"plan-error-line",children:"Fusion partner missing from snapshot"}),a.creatureId&&!n&&e.jsx("span",{className:"plan-error-line",children:"Creature missing from snapshot"})]})]})]}),Q&&e.jsxs("div",{className:"pb-compact-stats",children:[e.jsx("span",{className:"plan-label",children:he?"Fused base stats":"Base stats"}),e.jsxs("span",{className:"pb-compact-stat-line",children:["HP ",q(Q.health)," · Atk ",q(Q.attack)," · Int ",q(Q.intelligence)," · Def ",q(Q.defense)," · Spd ",q(Q.speed)," · Total ",e.jsx("strong",{children:q(Q.total)}),he&&B&&B.total!==Q.total&&e.jsxs("em",{children:[" (base ",q(B.total)," → fused ",q(Q.total),")"]})]})]}),ae.length>0&&e.jsxs("p",{className:"pb-compact-line",children:[e.jsx("span",{className:"plan-label",children:"Traits"})," ",ae.join(" · ")]}),U&&e.jsxs("p",{className:"pb-compact-line",children:[e.jsx("span",{className:"plan-label",children:"Artifact"})," ",A.join(" · ")]}),ge&&e.jsxs("p",{className:"pb-compact-line",children:[e.jsx("span",{className:"plan-label",children:"Nether Stone"})," ",X.join(" · ")]}),pe.length>0&&e.jsxs("div",{className:"pb-compact-line pb-compact-gems",children:[e.jsx("span",{className:"plan-label",children:"Spell Gems"})," ",pe.map(H=>e.jsx("span",{className:"pb-compact-gem",children:H.text},H.gi))]}),a.notes.trim()&&e.jsxs("p",{className:"pb-compact-line pb-compact-notes",children:[e.jsx("span",{className:"plan-label",children:"Slot commentary"})," ",a.notes.trim()]})]})}function Gs({build:a,data:o,index:i}){const t=a.specializationId?i.specById.get(a.specializationId)??null:null,n=yt(a,o);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Specialization"}),t&&e.jsxs("span",{className:"plan-inline-badge",children:[t.abbreviation," · ",t.name]})]}),t?e.jsxs(e.Fragment,{children:[e.jsxs("div",{className:"plan-tag-row",children:[t.isChallenge&&e.jsx("span",{className:"mini-tag mini-red",children:"Challenge"}),t.isNew2_0&&e.jsx("span",{className:"mini-tag mini-gold",children:"New in 2.0"}),t.starterAllowed&&e.jsx("span",{className:"mini-tag mini-green",children:"Starter-eligible"}),!t.isChallenge&&!t.isNew2_0&&!t.starterAllowed&&e.jsx("span",{className:"mini-tag",children:"Advanced"}),e.jsxs("span",{className:"plan-muted-inline",children:[n.length," perks in tree"]})]}),e.jsx("p",{className:"plan-prose",children:t.description}),t.unlockText&&e.jsxs("p",{className:"plan-rule-note",children:[e.jsx("strong",{children:"Unlock:"})," ",t.unlockText]})]}):a.specializationId?e.jsxs("p",{className:"plan-error-line",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," The chosen specialization is not in this data snapshot."]}):e.jsx("p",{className:"plan-none",children:"No specialization chosen yet."})]})}function qs({build:a,data:o,index:i}){const t=a.specializationId?i.specById.get(a.specializationId)??null:null,{spent:n}=kt(a,o),l=bn(a,o);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsxs("h3",{children:["Perks",t?` — ${t.name}`:""]}),e.jsxs("span",{className:"plan-count-pill",children:[q(n)," points spent"]})]}),e.jsxs("p",{className:"plan-rule-note",children:[o.rules.teamRules.perkPointRule," Perks are listed in the author's pick order."]}),l.length===0?e.jsx("p",{className:"plan-none",children:t?`No ${t.name} perks selected.`:"Choose a specialization to activate its perk tree."}):e.jsx("div",{className:"plan-table-wrap",children:e.jsxs("table",{className:"plan-table plan-perk-table",children:[e.jsx("thead",{children:e.jsxs("tr",{children:[e.jsx("th",{scope:"col",children:"Order"}),e.jsx("th",{scope:"col",children:"Perk"}),e.jsx("th",{scope:"col",children:"Ranks"}),e.jsx("th",{scope:"col",children:"Cost"}),e.jsx("th",{scope:"col",children:"Effect"})]})}),e.jsx("tbody",{children:l.map(({perk:c,rank:I,orderIndex:x})=>e.jsxs("tr",{children:[e.jsxs("td",{className:"plan-num plan-perk-order",children:["#",x+1]}),e.jsxs("td",{children:[e.jsx("strong",{children:c.name}),e.jsxs("div",{className:"plan-trait-tags",children:[c.ascension&&e.jsx("span",{className:"mini-tag mini-violet",children:"Ascension"}),c.anointmentEligible?e.jsx("span",{className:"mini-tag mini-green",children:"Anointment eligible"}):e.jsx("span",{className:"mini-tag",children:"Not anointment"})]})]}),e.jsxs("td",{className:"plan-num",children:[I," / ",c.ranks]}),e.jsxs("td",{className:"plan-num",children:[q(c.costPerRank)," × ",I," = ",e.jsx("strong",{children:q(I*c.costPerRank)})]}),e.jsx("td",{children:c.text})]},c.id))})]})})]})}function _s(a,o){const i=new Set;return a.anointments.map((t,n)=>{const l=o.perkById.get(t)??null;let c=null;return l?l.anointmentEligible?i.has(t)&&(c="Duplicate selection"):c=l.anointmentExcludedBy2_0?"Ineligible — excluded in 2.0":"Ineligible as an Anointment":c="Unknown perk — not in snapshot",l&&i.add(t),{pid:t,i:n,perk:l,issue:c}})}function Ks({build:a,data:o,index:i}){const t=a.specializationId?i.specById.get(a.specializationId)??null:null,n=o.rules.anointmentRules,l=Ba(a,o),c=ta(a,o,"Highborn"),I=ta(a,o,"Master of All"),x=[`base ${n.baseCap}`];c&&x.push(`Highborn +${a.ascensionAllSpecs?n.royal.highbornAscensionExtra:n.royal.highbornExtra}`),I&&x.push(`Master of All +${n.royal.masterOfAllExtra}`);const w=a.anointments.length>l,j=_s(a,i);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Anointments"}),e.jsxs("span",{className:`plan-count-pill${w?" is-bad":""}`,children:[a.anointments.length," / ",l," cap"]})]}),e.jsxs("p",{className:"plan-rule-note",children:["Effective cap: ",x.join(" + ")," = ",e.jsx("strong",{children:l}),".",(t==null?void 0:t.name)==="Royal"&&a.ascensionAllSpecs?" Highborn ascension mode is on: all other non-challenge specializations are treated as ascended.":""]}),w&&e.jsxs("p",{className:"plan-error-line",role:"alert",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," ",a.anointments.length," Anointments are equipped, but the cap for this setup is ",l,"."]}),j.length===0?e.jsx("p",{className:"plan-none",children:"No Anointments equipped."}):e.jsx("ul",{className:"plan-anoint-list",children:j.map(({pid:r,i:h,perk:m,issue:O})=>e.jsxs("li",{className:`plan-anoint${O?" is-bad":""}`,children:[e.jsxs("div",{className:"plan-anoint-head",children:[e.jsx("strong",{children:m?m.name:"Unknown perk"}),m&&e.jsx("span",{className:"plan-home-spec",children:m.specName}),O&&e.jsx("span",{className:"mini-tag mini-red",children:O})]}),m&&e.jsx("p",{className:"plan-anoint-text",children:m.text})]},`${r}-${h}`))}),e.jsxs("p",{className:"plan-rule-note",children:[e.jsx("strong",{children:"Where they come from:"})," ",n.sources," ",n.sourceKind]})]})}function Ws({build:a,data:o,index:i}){const t=o.rules.relicRules,n=a.relics.reduce((l,c)=>l+(c.relicId?sa(c.rank,o).total:0),0);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Relics"}),e.jsxs("span",{className:"plan-count-pill",children:[a.relics.length," planned · ",q(n)," Piety"]})]}),e.jsxs("p",{className:"plan-rule-note",children:["Unlock ",q(t.unlockCostPiety)," Piety; upgrades: ",t.upgradeCostFormula,". ",t.attunement]}),a.relics.length===0?e.jsx("p",{className:"plan-none",children:"No Relics planned."}):e.jsx("div",{className:"plan-relic-list",children:a.relics.map(l=>{var h;const c=l.relicId?i.relicById.get(l.relicId)??null:null;if(!c)return e.jsx("div",{className:"plan-relic",children:e.jsxs("p",{className:"plan-error-line",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," ",l.relicId?"Unknown Relic entry":"Relic not chosen"," (rank ",l.rank,")."]})},l.id);const I=sa(l.rank,o);let x;if(l.bearer==null)x="Unattuned";else if(l.bearer<0||l.bearer>5)x=`Invalid bearer (${l.bearer})`;else{const m=a.party[l.bearer],O=m!=null&&m.creatureId?i.creatureById.get(m.creatureId)??null:null;x=`Slot ${l.bearer+1} — ${O?O.name:"Empty"}`}const w=[...c.ranks].sort((m,O)=>m.rank-O.rank),j=w.filter(m=>m.rank<=l.rank),r=j.length?j[j.length-1].rank:null;return e.jsxs("div",{className:"plan-relic",children:[e.jsxs("div",{className:"plan-relic-head",children:[e.jsx("strong",{className:"plan-relic-name",children:c.name}),e.jsx("span",{className:"plan-relic-title",children:c.title}),e.jsxs("span",{className:"mini-tag mini-gold",children:["Rank ",l.rank]})]}),e.jsxs("div",{className:"plan-relic-meta",children:[e.jsxs("span",{children:[e.jsx("em",{children:"God"})," ",c.god]}),e.jsxs("span",{children:[e.jsx("em",{children:"Stat bonus"})," ",c.statBonus," (+",t.statBonusPerRankPct,"% per rank)"]}),e.jsxs("span",{children:[e.jsx("em",{children:"Bearer"})," ",x]}),e.jsxs("span",{children:[e.jsx("em",{children:"Piety"})," Awaken ",q(I.unlock)," + upgrades ",q(I.upgrades)," = ",e.jsx("strong",{children:q(I.total)})]})]}),j.length===0?e.jsxs("p",{className:"plan-muted-line",children:["No rank effects unlocked yet — the first unlocks at rank ",((h=w[0])==null?void 0:h.rank)??10,"."]}):e.jsx("ul",{className:"plan-effect-list",children:j.map(m=>e.jsxs("li",{className:m.rank===r?"is-newest":void 0,children:[e.jsxs("span",{className:"plan-rank-badge",children:["Rank ",m.rank]}),e.jsx("span",{children:m.text}),m.rank===r&&e.jsx("span",{className:"mini-tag mini-gold",children:"Newest"})]},m.rank))})]},l.id)})})]})}function Js({build:a,index:o}){const i=Object.entries(a.cardTargets).filter(([,t])=>t>0);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Card targets"}),e.jsxs("span",{className:"plan-count-pill",children:[i.length," set",i.length===1?"":"s"," targeted"]})]}),e.jsx("p",{className:"plan-rule-note",children:"Card drops come from battles against that family's creatures; higher creature Knowledge improves drop odds. Card set bonuses are account-wide."}),i.length===0?e.jsx("p",{className:"plan-none",children:"No card set targets."}):e.jsx("div",{className:"plan-cardset-list",children:i.map(([t,n])=>{const l=o.cardById.get(t);if(!l)return e.jsx("div",{className:"plan-cardset",children:e.jsxs("p",{className:"plan-error-line",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," Unknown card set entry (",t,") — target Tier ",Fe(n),"."]})},t);const c=[...l.tiers].sort((x,w)=>x.tier-w.tier),I=Math.round(n);return e.jsxs("div",{className:"plan-cardset",children:[e.jsxs("div",{className:"plan-cardset-head",children:[e.jsxs("strong",{children:[l.family," cards"]}),e.jsxs("span",{className:"mini-tag mini-gold",children:["Target Tier ",Fe(I)]}),I>c.length&&e.jsxs("span",{className:"mini-tag mini-red",children:["Beyond ",c.length," tiers"]})]}),e.jsx("ul",{className:"plan-tier-list",children:c.map(x=>{const w=I>=x.tier,j=I===x.tier;return e.jsxs("li",{className:`${w?"is-reached":""}${j?" is-target":""}`.trim()||void 0,children:[e.jsxs("span",{className:"plan-tier-name",children:["Tier ",Fe(x.tier)," ",e.jsx("em",{children:x.required>0?`${x.required} cards`:"card count unlisted"})]}),e.jsx("span",{className:"plan-tier-text",children:x.text}),e.jsx("span",{className:`mini-tag${j?" mini-gold":w?" mini-green":""}`,children:j?"Target":w?"Reached":"Not reached"})]},x.tier)})})]},t)})})]})}function Vs({build:a,data:o}){const i=Object.entries(a.guildTargets).filter(([,t])=>t>0);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Guild targets"}),e.jsxs("span",{className:"plan-count-pill",children:[i.length," target",i.length===1?"":"s"]})]}),e.jsx("p",{className:"plan-rule-note",children:o.reference.guildNotes}),i.length===0?e.jsx("p",{className:"plan-none",children:"No Guild targets set."}):e.jsx("div",{className:"plan-guild-list",children:i.map(([t,n])=>{const l=o.reference.guilds.find(c=>c.id===t);return l?e.jsxs("div",{className:"plan-guild",children:[e.jsxs("div",{className:"plan-guild-head",children:[e.jsx("strong",{children:l.name}),e.jsxs("span",{className:"mini-tag mini-gold",children:["Target rank ",n," / 50"]})]}),e.jsxs("p",{className:"plan-guild-meta",children:[e.jsx("em",{children:"Currency"})," ",l.currency," · ",e.jsx("em",{children:"Receptionist"})," ",l.receptionist]}),e.jsxs("p",{className:"plan-guild-bonuses",children:[e.jsx("em",{children:"Bonuses"})," ",l.bonuses.join(" · ")]}),e.jsxs("p",{className:"plan-guild-unlock",children:[e.jsx("em",{children:"Unlock"})," ",l.unlock]})]},t):e.jsxs("p",{className:"plan-error-line",children:[e.jsx(Ue,{size:14,"aria-hidden":"true"})," Unknown Guild entry (",t,") — target rank ",n,"."]},t)})}),e.jsxs("p",{className:"plan-rule-note",children:["Guild reference: ",e.jsx("a",{href:jt,target:"_blank",rel:"noreferrer noopener",children:vt})]})]})}function Ys({build:a,data:o,index:i}){const t=a.specializationId?i.specById.get(a.specializationId)??null:null,n=bn(a,o),l=Ba(a,o),c=a.anointments.map(r=>i.perkById.get(r)??null).filter(r=>!!r),I=a.relics.filter(r=>!!r.relicId).map(r=>{const h=i.relicById.get(r.relicId)??null;return h?{name:h.name,rank:r.rank,bearer:r.bearer}:null}).filter(r=>!!r),x=Object.entries(a.cardTargets).filter(([,r])=>r>0).map(([r,h])=>{const m=i.cardById.get(r);return m?`${m.family} Tier ${Fe(h)}`:`${r} Tier ${Fe(h)}`}),w=Object.entries(a.guildTargets).filter(([,r])=>r>0).map(([r,h])=>{const m=o.reference.guilds.find(O=>O.id===r);return`${(m==null?void 0:m.name)??r} rank ${h}`}),j=[];return j.push({key:"spec",label:"Specialization",text:t?`${t.name}${t.isChallenge?" (Challenge)":""}`:a.specializationId?"Unknown specialization":"Any specialization"}),n.length&&j.push({key:"perks",label:`Perks (${n.length})`,text:n.map(({perk:r,rank:h,orderIndex:m})=>`#${m+1} ${r.name} ${h}/${r.ranks}`).join(" · ")}),c.length&&j.push({key:"anointments",label:`Anointments (${a.anointments.length}/${l})`,text:c.map(r=>`${r.name} (${r.specName})`).join(" · ")}),I.length&&j.push({key:"relics",label:"Relics",text:I.map(r=>`${r.name} rank ${r.rank}${r.bearer!=null?` · Slot ${r.bearer+1}`:""}`).join(" · ")}),x.length&&j.push({key:"cards",label:"Card targets",text:x.join(" · ")}),w.length&&j.push({key:"guilds",label:"Guild targets",text:w.join(" · ")}),e.jsx("div",{className:"pb-team-compact",children:j.map(r=>e.jsxs("p",{children:[e.jsx("strong",{children:r.label})," ",e.jsx("span",{children:r.text})]},r.key))})}function Ka(a){return JSON.stringify([a.kind,a.label,a.detail??"",a.evidence??"",a.confidence,a.evidenceUrl??"",a.location??"",a.cost??"",a.prerequisites??""])}function Xs(a){const o=new Map;let i=1;for(const t of a)for(const n of t.claims){const l=Ka(n);o.has(l)||(o.set(l,i),i+=1)}return o}function Qs({item:a,citationNumbers:o}){return e.jsxs("div",{className:"plan-source-item is-compact","data-source-key":a.key,children:[e.jsx("h4",{className:"plan-source-item-title",children:a.title}),a.claims.length===0?e.jsx("p",{className:"plan-muted-line pb-source-unknown",children:"Unknown — no source recorded for this item in the 2.0 snapshot."}):e.jsx("ul",{className:"plan-compact-claims",children:a.claims.map((i,t)=>{const n=(o==null?void 0:o.get(Ka(i)))??t+1,l=Ua(i.evidence&&i.evidence!=="none"?i.evidence:i.confidence);return e.jsxs("li",{className:`is-${i.confidence}`,children:[e.jsxs("span",{className:"pb-cite-num",children:["[",n,"]"]})," ",e.jsx("strong",{children:Oe(i.label)}),i.cost?` · ${Oe(i.cost)}`:"",i.prerequisites?` · Needs: ${Oe(i.prerequisites)}`:"",e.jsxs("span",{className:"plan-compact-ev",children:[" [",l,"]"]})]},t)})})]})}function Zs({claim:a,data:o}){const i=zt(Fs(o)),t=a.evidence?i.find(m=>m.id===a.evidence):void 0,n=a.evidence&&a.evidence!=="none"?a.evidence:a.confidence,l=Ua(n),c=St(a.evidenceUrl)??(t==null?void 0:t.url)??"",I=Oe($t[a.kind]??It(a.kind||"unknown")),x=Oe(a.label),w=Oe(a.detail),j=Oe(a.location),r=Oe(a.cost),h=Oe(a.prerequisites);return e.jsxs("article",{className:`claim claim-${a.confidence} pb-full-claim`,children:[e.jsxs("div",{className:"claim-head",children:[e.jsxs("span",{className:"claim-kind",children:[a.kind==="realm"||a.kind==="exotic"?e.jsx($a,{size:13}):a.kind==="unknown"?e.jsx(Ct,{size:13}):e.jsx(Pt,{size:13}),I]}),e.jsx("span",{className:`conf-badge conf-${a.confidence}`,children:l})]}),e.jsx("div",{className:"claim-label",children:x}),w&&e.jsx("p",{className:"claim-detail",children:w}),(j||r||h)&&e.jsxs("dl",{className:"claim-meta",children:[j&&e.jsxs("div",{children:[e.jsxs("dt",{children:[e.jsx($a,{size:11}),"Where"]}),e.jsx("dd",{children:j})]}),r&&e.jsxs("div",{children:[e.jsxs("dt",{children:[e.jsx(ks,{size:11}),"Cost"]}),e.jsx("dd",{children:r})]}),h&&e.jsxs("div",{children:[e.jsxs("dt",{children:[e.jsx(vs,{size:11}),"Requires"]}),e.jsx("dd",{children:h})]})]}),e.jsxs("div",{className:"claim-foot pb-claim-foot",children:[c?e.jsxs("a",{href:c,target:"_blank",rel:"noreferrer noopener",className:"evidence-link",children:[(t==null?void 0:t.label)??l," ",e.jsx(La,{size:11,"aria-hidden":"true"})]}):e.jsx("span",{className:"evidence-name",children:(t==null?void 0:t.label)??(a.evidence&&a.evidence!=="none"?l:"No source recorded")}),c&&e.jsx("span",{className:"pb-claim-url",children:c})]})]})}function Ca({notes:a,onSave:o,readOnlyHint:i}){const[t,n]=u.useState(a),[l,c]=u.useState(!1),[I,x]=u.useState(null);u.useEffect(()=>{l||n(a)},[a,l]);const w=()=>{const r=t.trim();r!==a.trim()&&o(r),c(!1),x(Date.now())},j=()=>{n(a),c(!1)};return e.jsxs("div",{className:"pb-notes-editor pb-screen-only","data-notes-editor":!0,children:[e.jsxs("div",{className:"pb-notes-editor-head",children:[e.jsx("span",{className:"plan-label",children:"Build notes"}),I&&!l&&e.jsxs("span",{className:"pb-notes-saved",children:[e.jsx(On,{size:12,"aria-hidden":"true"})," Saved to build"]}),i&&!l&&e.jsx("span",{className:"pb-notes-hint",children:i})]}),l?e.jsxs(e.Fragment,{children:[e.jsx("textarea",{className:"input pb-notes-textarea",value:t,onChange:r=>n(r.target.value),rows:4,"aria-label":"Edit build notes",placeholder:"Pilot notes, turn order, swap instructions…"}),e.jsxs("div",{className:"pb-notes-actions",children:[e.jsx("button",{type:"button",className:"btn btn-sm btn-primary",onClick:w,children:"Save notes"}),e.jsx("button",{type:"button",className:"btn btn-sm btn-ghost",onClick:j,children:"Cancel"})]})]}):e.jsx("div",{className:"pb-notes-actions",children:e.jsx("button",{type:"button",className:"btn btn-sm",onClick:()=>c(!0),children:a.trim()?"Edit build notes":"Add build notes"})})]})}const ei={"data-backed":"Data-backed stats",mixed:"Mixed stats",proxy:"Proxy stats","profile-only":"Profile only"};function ni({badges:a}){return a.length===0?null:e.jsx("div",{className:"pb-v42-chips","aria-label":"Scenario badges",children:a.map(o=>e.jsx("span",{className:"pb-v42-chip",children:o},o))})}function ai({meta:a}){const o=a.level;return e.jsxs("div",{className:"pb-v42-inst","data-instability":o,children:[e.jsxs("div",{className:"pb-v42-inst-head",children:[e.jsx("span",{className:"pb-v42-cap",children:"Realm Instability"}),e.jsx("strong",{children:o===0?"0 · Off":`${o} / 5`}),e.jsx("span",{className:`pb-v42-status${o>0?" is-partial":""}`,children:o===0?"No modifiers applied":a.statusLabel})]}),e.jsx("div",{className:"pb-v42-inst-scale",role:"img","aria-label":`Realm Instability level ${o} of 5. ${o===0?"Off.":a.summary}`,children:[0,1,2,3,4,5].map(i=>e.jsx("span",{className:`pb-v42-inst-dot${i===o?" is-on":""}${i<o?" is-below":""}`},i))}),e.jsx("p",{className:"pb-v42-note",children:a.summary})]})}function ti({perTurn:a,wavesTotal:o=0,waveNums:i=[]}){if(a.length===0)return null;const t=640,n=168,l=44,c=16,I=14,x=32,w=t-l-c,j=n-I-x,r=B=>l+(a.length<=1?w/2:B/(a.length-1)*w),h=B=>I+j-Math.max(0,Math.min(100,B))/100*j,m=a.map((B,ee)=>`${r(ee).toFixed(1)},${h(B.enemyHpRemainingPct).toFixed(1)}`).join(" "),O=a.map((B,ee)=>`${r(ee).toFixed(1)},${h(B.teamHpRemainingPct).toFixed(1)}`).join(" "),xe=a[a.length-1],U=Math.max(1,Math.ceil(a.length/8));return e.jsxs("div",{className:"pb-v42-chart",children:[e.jsxs("div",{className:"pb-v42-chart-legend",children:[e.jsxs("span",{className:"is-enemy",children:[e.jsx("i",{"aria-hidden":"true"})," Enemy HP left"]}),e.jsxs("span",{className:"is-team",children:[e.jsx("i",{"aria-hidden":"true"})," Team HP left"]}),o>1&&e.jsxs("span",{className:"is-wave",children:["Waves on x-axis: ",o]})]}),e.jsxs("svg",{viewBox:`0 0 ${t} ${n}`,className:"pb-v42-svg",role:"img","aria-label":`HP remaining across ${a.length} turn${a.length===1?"":"s"}: enemy HP ends at ${xe.enemyHpRemainingPct}%, team HP ends at ${xe.teamHpRemainingPct}%.`,children:[[0,50,100].map(B=>e.jsxs("g",{children:[e.jsx("line",{x1:l,x2:t-c,y1:h(B),y2:h(B),className:"pb-v42-grid"}),e.jsx("text",{x:l-6,y:h(B)+4,textAnchor:"end",className:"pb-v42-axis",children:B})]},B)),m&&e.jsx("polyline",{points:m,className:"pb-v42-line is-enemy"}),O&&e.jsx("polyline",{points:O,className:"pb-v42-line is-team"}),a.map((B,ee)=>e.jsxs("g",{children:[e.jsx("circle",{cx:r(ee),cy:h(B.enemyHpRemainingPct),r:"3.2",className:"pb-v42-dot is-enemy"}),e.jsx("circle",{cx:r(ee),cy:h(B.teamHpRemainingPct),r:"3.2",className:"pb-v42-dot is-team"}),(ee%U===0||ee===a.length-1)&&e.jsx("text",{x:r(ee),y:n-10,textAnchor:"middle",className:"pb-v42-axis",children:o>1&&i[ee]!=null?`W${i[ee]}·T${B.turn}`:`T${B.turn}`})]},B.turn))]})]})}function si({ladder:a}){const o=typeof a.targetRd=="number"?`RD ${a.targetRd}`:"default RD";return e.jsxs("div",{className:"pb-v42-ladder","data-anchor-depth":a.anchorDepth,children:[e.jsxs("div",{className:"pb-v42-ladder-head",children:[e.jsx("span",{className:"pb-v42-cap",children:"Benchmark ladder"}),e.jsxs("span",{className:"pb-v42-note",children:["Real scenario library checks at target depth · ",o," · Ally Lv ",a.targetLevel]})]}),e.jsx("div",{className:"pb-v42-ladder-track",children:a.checks.map((i,t)=>{const n=i.def,l=i.readiness?ei[i.readiness]??i.readiness:null;return e.jsxs("div",{className:`pb-v42-ladder-step${i.available?"":" is-missing"}`,children:[e.jsxs("div",{className:"pb-v42-ladder-step-head",children:[e.jsx("span",{className:"pb-v42-ladder-num","aria-hidden":"true",children:t+1}),e.jsx("strong",{children:i.label}),(n==null?void 0:n.realmDepth)!=null&&e.jsxs("span",{className:"pb-v42-ladder-rd",children:["RD ",n.realmDepth]})]}),e.jsx("span",{className:"pb-v42-ladder-name",children:n?n.name:"Unavailable in this snapshot"}),e.jsxs("div",{className:"pb-v42-ladder-tags",children:[l&&e.jsx("span",{className:"pb-v42-chip",children:l}),i.isProxy&&e.jsx("span",{className:"pb-v42-chip is-proxy",children:"Labeled proxy"}),i.scenarioId&&!i.isProxy&&e.jsx("span",{className:"pb-v42-chip is-data",children:"Snapshot scenario"})]}),(n==null?void 0:n.description)&&e.jsx("span",{className:"pb-v42-ladder-desc",children:n.description})]},i.id)})}),a.notes.length>0&&e.jsx("ul",{className:"pb-v42-notes",children:a.notes.slice(0,4).map((i,t)=>e.jsx("li",{children:i},t))})]})}function ii({presets:a,defaultId:o}){var i;return e.jsxs("div",{className:"pb-v42-presets","data-preset-count":a.length,children:[e.jsxs("div",{className:"pb-v42-presets-head",children:[e.jsx("span",{className:"pb-v42-cap",children:"Optimizer goal presets"}),e.jsxs("span",{className:"pb-v42-note",children:["Each preset rewrites scoring weights · default: ",((i=a.find(t=>t.id===o))==null?void 0:i.label)??o]})]}),e.jsx("div",{className:"pb-v42-preset-grid",children:a.map(t=>e.jsxs("div",{className:`pb-v42-preset${t.id===o?" is-default":""}`,"data-preset-id":t.id,children:[e.jsxs("div",{className:"pb-v42-preset-head",children:[e.jsx("strong",{children:t.label}),t.id===o&&e.jsx("span",{className:"pb-v42-chip is-default",children:"Default"}),t.objectiveLabel&&e.jsx("span",{className:"pb-v42-chip is-objective",children:t.objectiveLabel})]}),e.jsxs("p",{className:"pb-v42-preset-opt",children:[e.jsx("span",{"aria-hidden":"true",children:"▸"})," ",t.optimizes]}),t.sacrifices&&e.jsxs("p",{className:"pb-v42-preset-sac",children:[e.jsx("span",{"aria-hidden":"true",children:"▾"})," ",t.sacrifices]}),e.jsxs("div",{className:"pb-v42-preset-foot",children:[e.jsx("span",{children:t.weightSummary}),(t.softCost||t.hardRd)&&e.jsxs("span",{className:"pb-v42-preset-flags",children:[t.softCost?"Soft cost":"",t.softCost&&t.hardRd?" · ":"",t.hardRd?"Hard RD filter":""]})]})]},t.id))})]})}function oi({objectives:a,scenarioCount:o,categoryCounts:i}){return e.jsxs("div",{className:"pb-v42-ref",children:[e.jsxs("div",{className:"pb-v42-ref-col",children:[e.jsx("span",{className:"pb-v42-cap",children:"Objectives"}),e.jsx("ul",{className:"pb-v42-ref-list",children:a.map(t=>e.jsxs("li",{children:[e.jsx("strong",{children:t.label}),e.jsx("span",{children:t.description})]},t.mode))}),e.jsx("span",{className:"pb-v42-cap pb-v42-cap-gap",children:"Custom scenario & depth"}),e.jsxs("ul",{className:"pb-v42-ref-list",children:[e.jsxs("li",{children:[e.jsx("strong",{children:"Scenario library"}),e.jsxs("span",{children:[o>0?`${o.toLocaleString("en-US")} in-game scenarios`:"In-game scenarios"," · ",i.map(t=>`${t.label} ${t.count}`).join(" · ")||"Realm, Story, Nether boss, Gate, Master, False God","."]})]}),e.jsxs("li",{children:[e.jsx("strong",{children:"Custom encounter"}),e.jsx("span",{children:"Build waves and enemy creatures in Numbers; custom encounters are labelled Custom in the simulator summary."})]}),e.jsxs("li",{children:[e.jsx("strong",{children:"Realm Depth"}),e.jsx("span",{children:"Teleportation Shrine depth is availability/label metadata (RD 1–99999); no enemy level curve is invented."})]})]})]}),e.jsxs("div",{className:"pb-v42-ref-col",children:[e.jsx("span",{className:"pb-v42-cap",children:"Stage presets (advisory caps)"}),e.jsx("div",{className:"pb-v42-stage-list",children:Tt.map(t=>{const n=Bt[t];return e.jsxs("div",{className:"pb-v42-stage",children:[e.jsxs("strong",{children:[n.label," ",e.jsx("em",{children:n.band})]}),e.jsx("span",{children:n.summary})]},t)})}),e.jsx("p",{className:"pb-v42-note",children:"Stage envelopes are planning caps for Optimize, not game restrictions; use legality checks in Checks."})]})]})}function li({gearMode:a,baselines:o,horizon:i,level:t,difficultyLabel:n}){const l=a!=="max";return e.jsxs("div",{className:"pb-v42-assume",children:[e.jsx("span",{className:"pb-v42-chip is-gear",children:l?"Benchmark gear":"Max gear"}),e.jsx("span",{className:"pb-v42-assume-text",children:l?"Benchmark gear = max normal Artifact (T50) with all stat/trick slots, max Spell Gems, no Relics, cards, Guilds or Nether Stones.":"Max gear includes maximum gear assumptions; compare to Benchmark gear for a normalized reading."}),e.jsxs("span",{className:"pb-v42-assume-meta",children:["Lv ",t," · ",i," turns · ",o.join(", ")," · ",n]})]})}const pi=`/* ==========================================================================
   Playbook v4 chrome — Direction C flat industrial (Siralim Industrial)
   11–12px chrome type floor. Parchment sheet styles follow below (unchanged
   print fidelity). Legacy Obsidian/Plan chrome layers were removed.
   ========================================================================== */

.playbook-page {
  --pb-paper-w: 210mm;
  --pb-paper-h: 297mm;
  --pb-pad-x: 12mm;
  --pb-pad-y: 12mm;
  --pb-chrome-panel: var(--panel);
  /* Sticky offset above the Playbook toolbar: 34px workspace nav on desktop/tablet, 0px on mobile (nav scrolls away). */
  --pb-workspace-h: var(--workspace-h, 34px);
  min-height: calc(var(--app-vh-stable, 100vh) - var(--header-h, 36px));
}
.playbook-page.pb-letter { --pb-paper-w: 8.5in; --pb-paper-h: 11in; }
.playbook-page.pb-narrow { --pb-pad-x: 9mm; --pb-pad-y: 9mm; }

@media screen {
  .playbook-page .build-nav {
    background: #101310;
    border-bottom: 1px solid #3a3d2c;
    box-shadow: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  .playbook-page .build-nav-tab { font-size: 11px; padding: 0 7px; gap: 4px; }
  .playbook-page .build-nav-tab:hover { color: var(--ink); background: rgba(192, 162, 92, 0.06); }
  .playbook-page .build-nav-tab:hover svg { transform: none; }
  .playbook-page .build-nav-tab.is-active {
    color: var(--gold-bright);
    background: transparent;
    box-shadow: inset 0 -2px 0 var(--gold-bright);
    text-shadow: none;
  }
  .playbook-page .build-nav-glider { background: var(--gold-bright); box-shadow: none; border-radius: 0; }
  .playbook-page .build-nav-extra .pb-toolbar-updated {
    border-radius: var(--radius-sm);
    padding: 1px 6px;
    font-size: 11px;
    color: var(--muted);
    background: #1b211c;
    border: 1px solid #3a3d2c;
    box-shadow: none;
  }
}

/* Sticky toolbar ----------------------------------------------------------- */
.pb-toolbar {
  position: sticky;
  top: var(--pb-workspace-h, 34px);
  z-index: 47;
  background: #101310;
  border-bottom: 1px solid #3a3d2c;
  box-shadow: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
.pb-toolbar-inner {
  max-width: var(--shell-max, 1280px);
  margin: 0 auto;
  padding: 3px var(--shell-gutter, 16px);
  display: flex;
  align-items: center;
  gap: 4px 8px;
  flex-wrap: wrap;
  min-height: 33px;
}
.pb-preset-chips {
  position: relative;
  isolation: isolate;
  display: inline-grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  padding: 2px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #0c0f0c;
  box-shadow: none;
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
}
.pb-preset-glider {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 2px;
  width: calc(50% - 2px);
  z-index: 0;
  border-radius: var(--radius-sm);
  pointer-events: none;
  border: 1px solid #766a3d;
  background: rgba(192, 162, 92, 0.16);
  box-shadow: none;
  transition: transform 140ms var(--obs-ease-out);
}
.pb-preset-chips[data-preset="full"] .pb-preset-glider { transform: translateX(100%); }
.pb-preset-chip {
  position: relative;
  z-index: 1;
  border: 0;
  background: transparent;
  color: var(--muted);
  border-radius: var(--radius-sm);
  padding: 1px 8px;
  min-height: 24px;
  font-family: var(--font-sans);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  white-space: nowrap;
  transition: color var(--obs-d1) ease;
}
.pb-preset-chip:hover { color: var(--ink); }
.pb-preset-chip:active { transform: none; }
.pb-preset-chip.is-active { color: var(--gold-bright); text-shadow: none; }

.pb-toolbar-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  flex-wrap: wrap;
  min-width: 0;
}
.pb-toolbar-actions .btn {
  flex: 0 0 auto;
  min-height: 26px;
  height: 26px;
  padding: 0 8px;
  font-size: 11.5px;
  gap: 4px;
  border-radius: var(--radius-sm);
}
.pb-toolbar-actions .btn svg { width: 13px; height: 13px; }

/* Snapshot chip + measured InfoTip dialog popover --------------------------- */
.pb-snapshot-chip { position: relative; display: inline-flex; align-items: center; }
.pb-snapshot-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 7px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #161b16;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
  list-style: none;
}
.pb-snapshot-trigger:hover { border-color: #6a623c; color: var(--ink-soft); }
.pb-snapshot-chip.is-stale .pb-snapshot-trigger { border-color: rgba(215, 138, 112, 0.45); background: rgba(215, 138, 112, 0.08); color: #e8c58f; }
.pb-snapshot-dot { width: 5px; height: 5px; flex: none; border-radius: 1px; background: var(--gold); }
.pb-snapshot-chip.is-stale .pb-snapshot-dot { background: var(--ember); }
.pb-snapshot-pop {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--ink-soft);
  white-space: normal;
  text-align: left;
}
.pb-snapshot-pop strong { color: var(--gold-bright); font-size: 12px; }
.pb-snapshot-state { color: #e8c58f; }
.pb-refresh-snapshot { min-height: 26px; height: 26px; padding: 0 7px; font-size: 11px; gap: 4px; }

/* Layout ------------------------------------------------------------------- */
.pb-layout {
  max-width: var(--shell-max, 1280px);
  margin: 0 auto;
  padding: 6px var(--shell-gutter, 16px) 28px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "options" "main";
  gap: 5px;
  align-items: start;
}
.pb-main { grid-area: main; min-width: 0; }
.pb-main .plan-sheet-wrap { margin: 6px auto 0; max-width: calc(var(--pb-paper-w) + 20px); padding: 0 10px; }
.pb-empty { max-width: 620px; margin: 14px auto 0; border: 0; padding: 0; background: transparent; }
.pb-empty .obs-diorama { padding: 14px 12px; }
.pb-missing-wrap { max-width: 560px; margin: 0 auto; padding: 18px 16px 30px; }
.pb-attribution {
  margin: 8px auto 0;
  max-width: 720px;
  padding: 0 10px;
  text-align: center;
  font-size: 11px;
  line-height: 1.45;
  color: var(--muted);
}

/* Sticky pager ------------------------------------------------------------- */
.pb-pager-anchor { height: 0; margin: 0; padding: 0; pointer-events: none; }
.pb-pager {
  position: sticky;
  top: calc(var(--pb-workspace-h, 34px) + var(--pb-toolbar-h, 33px));
  z-index: 46;
  isolation: isolate;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 5px 8px;
  flex-wrap: wrap;
  max-width: calc(var(--pb-paper-w) + 20px);
  min-height: 30px;
  margin: 0 auto;
  padding: 4px 6px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: var(--panel);
  box-shadow: none;
}
.pb-pager-progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: #262c25;
  pointer-events: none;
}
.pb-pager-progress > span {
  display: block;
  height: 100%;
  background: var(--gold-bright);
  box-shadow: none;
  transition: width 160ms var(--obs-ease-out);
}
.pb-pager-buttons { display: inline-flex; align-items: center; gap: 3px; }
.pb-pager-btn { min-height: 24px; height: 24px; padding: 0 6px; font-size: 11px; gap: 3px; border-radius: var(--radius-sm); }
.pb-pager-btn:not(:disabled):hover { color: var(--gold-bright); border-color: #6a623c; }
.pb-pager-count {
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  padding: 0 3px;
  font-variant-numeric: tabular-nums;
}
.pb-pager-count b {
  display: inline-block;
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 700;
  color: var(--gold-bright);
  animation: pb-count-pop 140ms var(--obs-ease-spring) both;
}
.pb-pager-section { display: none; }
@keyframes pb-count-pop { from { transform: scale(0.82); opacity: 0.5; } to { transform: none; opacity: 1; } }
.pb-pager-jump {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
  font-size: 11px;
  color: var(--muted);
}
.pb-pager-jump > span { font-weight: 650; white-space: nowrap; }
.pb-pager .pb-pager-select {
  width: auto;
  max-width: 240px;
  min-width: 140px;
  min-height: 24px;
  height: 24px;
  padding: 0 20px 0 6px;
  font-size: 11px;
  border-radius: var(--radius-sm);
  background-position: right 5px center, 0 0;
}
.pb-pager-meta {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--muted);
  white-space: nowrap;
}

.playbook-page .plan-page-sheet,
.playbook-page .pb-step-row,
.playbook-page .pb-shop-row {
  scroll-margin-top: calc(var(--pb-workspace-h, 34px) + var(--pb-toolbar-h, 33px) + var(--pb-pager-h, 30px) + 10px);
}

/* Narrow inline Options row + bottom sheet --------------------------------- */
.pb-inline-options {
  grid-area: options;
  min-width: 0;
  background: #161a16;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  color: var(--ink-soft);
  font-size: 11px;
  scroll-margin-top: calc(var(--pb-workspace-h, 34px) + var(--pb-toolbar-h, 33px) + 10px);
}
.pb-inline-options-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 34px;
  padding: 0 9px;
  border: 0;
  border-radius: var(--radius-sm);
  background: #161a16;
  color: var(--ink-soft);
  cursor: pointer;
  user-select: none;
  text-align: left;
}
.pb-inline-options-summary:hover { background: #1a1f1a; }
.pb-inline-options-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--gold);
  white-space: nowrap;
}
.pb-inline-options-title svg { color: var(--gold-bright); flex: none; }
.pb-inline-options-meta {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  margin-left: auto;
}
.pb-inline-options-chevron { flex: none; color: var(--muted); }

.pb-options-sheet-layer {
  position: fixed;
  inset: 0;
  z-index: 95;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: 0;
  background: rgba(5, 7, 5, 0.62);
}
.pb-options-sheet {
  width: min(560px, 100%);
  max-height: 82vh;
  max-height: 82dvh;
  display: flex;
  flex-direction: column;
  border: 1px solid #6a623c;
  border-bottom: 0;
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
  background: #161a16;
  color: var(--ink-soft);
  box-shadow: var(--shadow-2);
}
.pb-options-sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
  padding: 4px 8px 4px 10px;
  border-bottom: 1px solid #3a3d2c;
  background: #101310;
}
.pb-options-sheet-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--gold);
}
.pb-options-sheet-close { width: 32px; height: 32px; padding: 0; }
.pb-options-sheet-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  padding: 8px 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.pb-rail-head-sheet { gap: 0; }

/* Sheet presets + jump-to-section list (mobile/tablet bottom sheet only) ------- */
.pb-sheet-presets {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 8px 8px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #121612;
}
.pb-sheet-presets-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.pb-sheet-presets .pb-preset-chips { width: 100%; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pb-sheet-presets .pb-preset-chip { min-height: 32px; padding: 0 8px; }
.pb-jump-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 8px 8px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #121612;
}
.pb-jump-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.pb-jump-meta {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
}
.pb-jump-list { display: flex; flex-direction: column; gap: 3px; }
.pb-jump-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  padding: 0 8px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #161a16;
  color: var(--ink-soft);
  font-family: var(--font-sans);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.25;
  text-align: left;
  cursor: pointer;
}
.pb-jump-item:hover { border-color: #6a623c; color: var(--gold-bright); background: #1a1f1a; }
.pb-jump-item.is-active { border-color: rgba(180, 160, 100, 0.55); background: rgba(192, 162, 92, 0.12); color: var(--gold-bright); }
.pb-jump-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-jump-page { flex: none; font-family: var(--font-mono); font-size: 11px; color: var(--muted); }
.pb-jump-item.is-active .pb-jump-page { color: var(--gold-bright); }

/* Desktop sticky right rail (>=1180px) -------------------------------------- */
.pb-rail {
  color: var(--ink-soft);
  font-size: 11px;
  min-width: 0;
}
@media (min-width: 1180px) {
  .pb-layout {
    grid-template-columns: minmax(0, 1fr) 300px;
    grid-template-areas: "main rail";
    gap: 10px;
    align-items: start;
    padding-bottom: 0;
  }
  .pb-main { padding-bottom: 28px; }
  .pb-rail {
    grid-area: rail;
    position: sticky;
    top: calc(var(--pb-workspace-h, 34px) + var(--pb-toolbar-h, 33px) + 6px);
    align-self: start;
    max-height: calc(var(--app-vh-stable, 100vh) - var(--pb-workspace-h, 34px) - var(--pb-toolbar-h, 33px) - 14px);
    overflow-y: auto;
    overflow-x: hidden;
    /* In-page sticky rail: chain wheel/touch to the page at edges or when it fits. */
    -webkit-overflow-scrolling: touch;
    touch-action: pan-y;
    background: #161a16;
    border: 1px solid #3a3d2c;
    border-radius: var(--radius-sm);
    scrollbar-width: thin;
    scrollbar-color: #4a4a33 #111511;
    scrollbar-gutter: stable;
  }
  .pb-rail::-webkit-scrollbar { width: 7px; }
  .pb-rail::-webkit-scrollbar-track { background: #111511; }
  .pb-rail::-webkit-scrollbar-thumb { background: #3d4132; border: 1px solid #111511; border-radius: 0; }
  .pb-rail-pinned {
    position: sticky;
    top: 0;
    z-index: 3;
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 6px 8px 7px;
    background: #161a16;
    border-bottom: 1px solid #3a3d2c;
  }
  .pb-rail .pb-opt-group { border-bottom: 1px solid #2c3127; }
  .pb-rail .pb-opt-group:last-of-type { border-bottom: 0; }
  .pb-rail .pb-options-progress { background: #121612; }
  .pb-rail .pb-options-note { padding: 5px 8px 8px; }
}
@media (max-width: 1179.98px) {
  .pb-layout {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "options" "main";
    gap: 4px;
  }
  .pb-rail { display: none; }
}

/* Options surfaces --------------------------------------------------------- */
.pb-rail-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.pb-rail-head-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}
.pb-rail-head-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.pb-options-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--gold);
  white-space: nowrap;
}
.pb-options-eyebrow::before {
  content: '';
  width: 4px;
  height: 4px;
  flex: none;
  background: var(--gold);
}
.pb-options-size {
  padding: 1px 5px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #121612;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
}
.pb-override-chip,
.pb-default-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 22px;
  padding: 0 5px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #121612;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
}
.pb-override-chip { border-color: rgba(180, 160, 100, 0.4); color: var(--gold-bright); }
.pb-override-clear {
  height: 18px;
  padding: 0 4px;
  border: 1px solid rgba(180, 160, 100, 0.4);
  border-radius: var(--radius-sm);
  background: rgba(192, 162, 92, 0.12);
  color: var(--gold-bright);
  font-family: var(--font-mono);
  font-size: 11px;
}
.pb-override-clear:hover { background: rgba(192, 162, 92, 0.22); }
.pb-settings-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--gold-bright);
  font-size: 11px;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
  white-space: nowrap;
}
.pb-settings-link:hover { color: var(--ink); }
.pb-options-note {
  margin: 0;
  padding: 6px 8px 8px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.35;
}

.pb-opt-group { min-width: 0; }
.pb-opt-summary {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 8px;
  cursor: pointer;
  list-style: none;
  user-select: none;
  background: transparent;
}
.pb-opt-summary::-webkit-details-marker { display: none; }
.pb-opt-summary::marker { content: ''; }
.pb-opt-summary:hover { background: rgba(192, 162, 92, 0.06); }
.pb-opt-summary:focus-visible { outline: 2px solid var(--gold-bright); outline-offset: -2px; }
.pb-opt-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--gold);
  white-space: nowrap;
}
.pb-opt-label::before {
  content: '';
  width: 4px;
  height: 4px;
  flex: none;
  background: var(--gold);
}
.pb-opt-summary-meta {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.pb-opt-chevron { flex: none; color: var(--muted); transition: transform 140ms var(--obs-ease-out); }
.pb-opt-group[open] > .pb-opt-summary .pb-opt-chevron { transform: rotate(180deg); color: var(--gold-bright); }
.pb-opt-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 2px 8px 9px;
  min-width: 0;
}
.pb-opt-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
  align-items: start;
}
.pb-opt-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  min-width: 0;
}
.pb-opt-field > span { padding-left: 1px; }
.pb-opt-field .obs-field {
  width: 100%;
  min-width: 0;
  height: 28px;
  min-height: 28px;
  font-size: 11.5px;
  border-radius: var(--radius-sm);
}
.pb-opt-check {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  padding: 0;
  font-size: 11.5px;
  color: var(--ink-soft);
  line-height: 1.35;
  cursor: pointer;
}
.pb-opt-check > input { margin-top: 1px; }
.pb-opt-check-inline { align-items: center; padding-top: 14px; }
.pb-opt-check-inline > input { margin-top: 0; }
.pb-opt-hint { margin: 0; color: var(--muted); font-size: 11px; line-height: 1.35; }

.pb-rail input[type="checkbox"],
.pb-options-sheet input[type="checkbox"],
.pb-export-modal input[type="checkbox"],
.pb-export-sheet input[type="checkbox"] {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  flex: none;
  margin: 0;
  border: 1px solid #5a5638;
  border-radius: var(--radius-sm);
  background: #0c0f0c;
  box-shadow: none;
  cursor: pointer;
}
.pb-rail input[type="checkbox"]:hover,
.pb-options-sheet input[type="checkbox"]:hover,
.pb-export-modal input[type="checkbox"]:hover,
.pb-export-sheet input[type="checkbox"]:hover { border-color: #c0a25c; }
.pb-rail input[type="checkbox"]:checked,
.pb-options-sheet input[type="checkbox"]:checked,
.pb-export-modal input[type="checkbox"]:checked,
.pb-export-sheet input[type="checkbox"]:checked {
  border-color: var(--gold-bright);
  background-color: var(--gold);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%2312150f' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: center;
  box-shadow: none;
}
.pb-rail input[type="checkbox"]:focus-visible,
.pb-options-sheet input[type="checkbox"]:focus-visible,
.pb-export-modal input[type="checkbox"]:focus-visible,
.pb-export-sheet input[type="checkbox"]:focus-visible { outline: 2px solid var(--gold-bright); outline-offset: 1px; }
.pb-rail input[type="checkbox"]:disabled,
.pb-options-sheet input[type="checkbox"]:disabled { opacity: 0.45; cursor: not-allowed; }

.pb-options-list { display: flex; flex-direction: column; gap: 2px; }
.pb-option {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto auto;
  gap: 5px;
  align-items: center;
  min-height: 30px;
  padding: 3px 5px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: #121612;
  cursor: pointer;
}
.pb-option:hover { background: #1b211c; border-color: #3a3d2c; }
.pb-option.is-on { border-color: rgba(180, 160, 100, 0.3); background: rgba(192, 162, 92, 0.08); }
.pb-option.is-on:hover { border-color: rgba(180, 160, 100, 0.45); }
.pb-option.is-unavailable { opacity: 0.65; cursor: default; }
.pb-option-text { display: flex; flex-direction: column; gap: 0; min-width: 0; cursor: pointer; }
.pb-option-text strong { font-size: 11.5px; font-weight: 650; color: var(--ink); line-height: 1.25; overflow-wrap: anywhere; }
.pb-option-pages {
  padding: 0 4px;
  border: 1px solid rgba(180, 160, 100, 0.3);
  border-radius: var(--radius-sm);
  background: rgba(192, 162, 92, 0.08);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 650;
  color: var(--gold-bright);
  white-space: nowrap;
}
.pb-option-pages.is-empty { color: var(--muted); border-style: dashed; border-color: #3a3d2c; background: transparent; }
.pb-option-order { display: inline-flex; flex-direction: row; gap: 2px; }
.pb-order-btn {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #101410;
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  line-height: 1;
}
.pb-order-btn svg { width: 11px; height: 11px; }
.pb-order-btn:hover:not(:disabled) { color: var(--gold-bright); border-color: #6a623c; background: rgba(192, 162, 92, 0.12); }
.pb-order-btn:disabled { opacity: 0.3; cursor: default; }

.pb-options-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.pb-options-actions .btn { min-height: 28px; height: 28px; font-size: 11px; padding: 0 7px; border-radius: var(--radius-sm); }
.pb-options-state { flex-basis: 100%; font-size: 11px; color: var(--muted); line-height: 1.35; }

.pb-options-progress {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 7px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #121612;
  font-size: 11px;
  color: var(--muted);
}
.pb-options-progress strong { color: var(--ink); }
.pb-progress-overall {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
}
.pb-options-progress .pb-progress-track {
  flex: 1 1 auto;
  height: 5px;
  border: 0;
  border-radius: 1px;
  background: #262c25;
  overflow: hidden;
  display: inline-block;
}
.pb-options-progress .pb-progress-fill {
  display: block;
  height: 100%;
  border-radius: 0;
  background: var(--gold-bright);
  box-shadow: none;
  transition: width 160ms var(--obs-ease-out);
}
.pb-progress-pct { font-weight: 700; color: var(--gold-bright); min-width: 32px; text-align: right; }
.pb-progress-counts { display: flex; flex-wrap: wrap; gap: 2px 10px; font-size: 11px; line-height: 1.3; color: var(--muted); }
.pb-progress-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.pb-progress-actions .btn { min-height: 28px; height: 28px; font-size: 11px; padding: 0 7px; border-radius: var(--radius-sm); }
.pb-reset-confirm { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; flex-basis: 100%; font-size: 11px; color: var(--ink-soft); }
.pb-reset-confirm .btn { min-height: 28px; height: 28px; font-size: 11px; }
.pb-undo-btn { align-self: flex-start; min-height: 28px; height: 28px; font-size: 11px; }

/* Export sheet + Markdown preview ------------------------------------------ */
.pb-export-sheet { display: flex; flex-direction: column; gap: 8px; }
.pb-export-options { display: flex; flex-direction: column; gap: 5px; }
.pb-export-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  flex-wrap: wrap;
  padding: 7px 8px;
  border: 1px solid #3a3d2c;
  border-radius: var(--radius-sm);
  background: #121612;
  min-width: 0;
}
.pb-export-option-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 220px; }
.pb-export-option-main strong { font-size: 12px; color: var(--ink); font-weight: 700; }
.pb-export-ext { margin-left: 4px; font-family: var(--font-mono); font-size: 11px; font-weight: 500; color: var(--muted); }
.pb-export-option-main > span { font-size: 11.5px; line-height: 1.35; color: var(--muted); }
.pb-export-option-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.pb-export-option-actions .btn { min-height: 30px; height: 30px; padding: 0 8px; font-size: 11.5px; gap: 4px; }
.pb-export-modal { display: flex; flex-direction: column; gap: 7px; }
.pb-export-textarea { width: 100%; font-family: var(--font-mono); font-size: 11.5px; line-height: 1.45; resize: vertical; min-height: 240px; }
.pb-export-actions { display: flex; flex-wrap: wrap; gap: 5px; }
.pb-toast { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; }
.pb-toast-undo { border: 1px solid rgba(180, 160, 100, 0.5); background: transparent; border-radius: var(--radius-sm); padding: 1px 6px; font-size: 11px; cursor: pointer; }

/* Mobile chrome (≤720px): single 44px toolbar row + single 44px pager row.
   The workspace nav scrolls away on Playbook phones so only toolbar (45px) +
   pager (46px) stay pinned (~91px sticky stack, down from 165px).              */
@media screen and (max-width: 720px) {
  .playbook-page { --pb-workspace-h: 0px; }
  .playbook-page .build-nav { position: static; }

  .pb-toolbar { top: 0; }
  .pb-toolbar-inner {
    flex-wrap: nowrap;
    gap: 6px;
    padding: 0 8px;
    min-height: 44px;
    height: 44px;
  }
  .pb-toolbar-actions {
    margin-left: 0;
    gap: 4px;
    flex-wrap: nowrap;
    flex: 1 1 auto;
    justify-content: flex-end;
    min-width: 0;
  }
  .pb-toolbar-actions .btn {
    flex: 0 0 auto;
    min-height: 44px;
    height: 44px;
    min-width: 44px;
    padding: 0 9px;
    font-size: 11.5px;
    gap: 5px;
    border-radius: var(--radius-sm);
  }
  .pb-toolbar-actions .btn svg { width: 15px; height: 15px; }
  .pb-mobile-options-btn { margin-right: auto; }
  .pb-overflow { position: static; display: inline-flex; flex: none; }
  .pb-overflow-toggle.is-open { border-color: #6a623c; color: var(--gold-bright); }
  .pb-overflow-menu {
    position: absolute;
    top: calc(100% + 2px);
    right: 8px;
    z-index: 90;
    width: min(296px, calc(100% - 16px));
    max-height: min(420px, calc(var(--app-vh-stable, 100vh) * 0.64));
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    touch-action: pan-y;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 5px;
    border: 1px solid #6a623c;
    border-radius: var(--radius-sm);
    background: #161a16;
    color: var(--ink-soft);
    box-shadow: var(--shadow-2, 0 12px 28px rgba(0, 0, 0, 0.5));
  }
  .pb-overflow-item {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    min-height: 48px;
    padding: 6px 8px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--ink-soft);
    font-family: var(--font-sans);
    text-align: left;
    cursor: pointer;
  }
  .pb-overflow-item:hover,
  .pb-overflow-item:focus-visible { background: rgba(192, 162, 92, 0.1); border-color: #3a3d2c; color: var(--ink); }
  .pb-overflow-item > svg { flex: none; color: var(--gold-bright); }
  .pb-overflow-item-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .pb-overflow-item-text strong { font-size: 12px; font-weight: 700; color: var(--ink); }
  .pb-overflow-item-text em {
    font-style: normal;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pb-overflow-sep { height: 1px; margin: 3px 2px; background: #3a3d2c; }
  .pb-overflow-snapshot {
    display: flex;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 5px 7px;
    padding: 7px 8px 6px;
    font-size: 11.5px;
    line-height: 1.38;
  }
  .pb-overflow-snapshot .pb-snapshot-dot { margin-top: 5px; }
  .pb-overflow-snapshot.is-stale .pb-snapshot-dot { background: var(--ember); }
  .pb-overflow-snapshot-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 160px; }
  .pb-overflow-snapshot-text strong { font-size: 12px; color: var(--gold-bright); }
  .pb-overflow-snapshot-text em { font-style: normal; font-size: 11px; color: var(--muted); }
  .pb-overflow-snapshot .pb-refresh-snapshot { flex: 1 1 100%; min-height: 44px; height: 44px; justify-content: center; }

  .pb-layout {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "main";
    padding: 5px 8px 24px;
    gap: 0;
  }
  .pb-inline-options { display: none; }

  /* Options bottom sheet */
  .pb-options-sheet { max-height: 86vh; }
  .pb-options-sheet-head { min-height: 52px; padding: 4px 6px 4px 10px; gap: 8px; }
  .pb-options-sheet-title { flex: 1 1 auto; min-width: 0; }
  .pb-options-sheet-head .pb-options-size { flex: none; }
  .pb-options-sheet-close { width: 44px; height: 44px; flex: none; }
  .pb-options-sheet-body { padding: 8px 8px 16px; gap: 7px; }
  .pb-options-sheet-body input[type="checkbox"] { width: 20px; height: 20px; }
  .pb-settings-link { min-height: 44px; padding: 0 4px; }
  .pb-override-chip, .pb-default-chip { min-height: 46px; padding: 0 6px 0 8px; }
  .pb-override-clear { min-height: 44px; padding: 0 10px; }
  .pb-sheet-presets { padding: 8px 8px 9px; gap: 6px; }
  .pb-sheet-presets .pb-preset-chip { min-height: 44px; padding: 0 8px; font-size: 12px; }
  .pb-sheet-presets .pb-preset-pages { display: inline; }
  .pb-jump-group { padding: 8px 8px 9px; gap: 6px; }
  .pb-jump-item { min-height: 44px; padding: 0 10px; font-size: 12px; }
  .pb-opt-summary { min-height: 44px; padding: 0 6px; font-size: 11px; }
  .pb-opt-summary-meta { white-space: normal; text-align: right; }
  .pb-opt-body { padding: 2px 6px 10px; gap: 7px; }
  .pb-opt-field { font-size: 11px; }
  .pb-opt-field .obs-field { height: 44px; min-height: 44px; font-size: 12px; }
  .pb-opt-check { font-size: 12px; min-height: 44px; align-items: center; }
  .pb-opt-check > input { margin-top: 0; }
  .pb-opt-check-inline { padding-top: 0; }
  .pb-opt-hint { font-size: 11px; }
  .pb-option { min-height: 44px; padding: 4px 6px; gap: 5px; grid-template-columns: 20px minmax(0, 1fr) auto auto; }
  .pb-option-text { align-self: stretch; justify-content: center; min-height: 44px; }
  .pb-option-text strong { font-size: 12px; }
  .pb-order-btn { width: 44px; height: 44px; }
  .pb-option-pages { min-height: 24px; display: inline-flex; align-items: center; }
  .pb-options-actions .btn,
  .pb-progress-actions .btn,
  .pb-reset-confirm .btn,
  .pb-undo-btn { min-height: 44px; height: 44px; font-size: 11.5px; }
  .pb-options-progress, .pb-progress-counts { font-size: 11px; }
  .pb-reset-confirm { font-size: 11.5px; }
  .pb-export-option { padding: 8px; }
  .pb-export-option-actions { width: 100%; }
  .pb-export-option-actions .btn { flex: 1 1 auto; min-height: 44px; height: 44px; font-size: 12px; }
  .pb-export-textarea { font-size: 12px; }
  .playbook-page .modal-head .icon-btn { width: 44px; height: 44px; }

  /* Pager: Prev · Page x/y + section · Next (jump moved into Options) */
  .pb-pager {
    top: calc(var(--pb-workspace-h, 0px) + var(--pb-toolbar-h, 44px));
    height: 46px;
    min-height: 46px;
    padding: 0;
    gap: 0;
    flex-wrap: nowrap;
    border-radius: var(--radius-sm);
  }
  .pb-pager-buttons { display: flex; align-items: center; gap: 4px; flex: 1 1 auto; width: 100%; height: 100%; min-width: 0; }
  .pb-pager-btn { flex: none; min-height: 44px; height: 44px; min-width: 44px; padding: 0 9px; font-size: 11.5px; gap: 3px; }
  .pb-pager-btn svg { width: 15px; height: 15px; }
  .pb-pager-count {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    padding: 0 4px;
    font-size: 11.5px;
    line-height: 1.2;
    text-align: center;
    overflow: hidden;
  }
  .pb-pager-page { display: block; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pb-pager-count b { font-size: 12px; }
  .pb-pager-section {
    display: block;
    max-width: 100%;
    font-family: var(--font-sans);
    font-size: 11px;
    font-weight: 500;
    line-height: 1.2;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pb-pager-jump { display: none; }
  .pb-pager-meta { display: none; }
}

/* Print -------------------------------------------------------------------- */
@media print {
  @page { margin: 0; }
  .build-nav, .pb-toolbar, .pb-pager, .pb-pager-anchor, .pb-rail, .pb-inline-options, .pb-options-sheet-layer,
  .pb-snapshot-chip, .toast, .modal-layer, .topbar, .mobile-nav, .site-footer,
  .pb-screen-only, .pb-attribution, .pb-notes-editor, .pb-sheet-toggle { display: none !important; }
  html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
  .playbook-page, .pb-layout, .pb-main { display: block !important; margin: 0 !important; padding: 0 !important; max-width: none !important; width: auto !important; background: #fff !important; min-height: 0 !important; }
  .pb-main .plan-sheet-wrap { display: block !important; margin: 0 !important; padding: 0 !important; width: auto !important; max-width: none !important; }
  .playbook-page .plan-doc.plan-page-sheet {
    width: var(--pb-paper-w) !important;
    min-height: var(--pb-paper-h) !important;
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
    margin: 0 !important;
    padding: var(--pb-pad-y) var(--pb-pad-x) !important;
    border: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    break-after: page !important;
    page-break-after: always !important;
    break-inside: auto !important;
    page-break-inside: auto !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .playbook-page .plan-doc.plan-page-sheet:last-of-type { break-after: auto !important; page-break-after: auto !important; }
  .playbook-page .plan-doc .plan-panel,
  .playbook-page .plan-doc .plan-slot,
  .playbook-page .plan-doc .plan-trait,
  .playbook-page .plan-doc .plan-mat,
  .playbook-page .plan-doc .plan-anoint,
  .playbook-page .plan-doc .plan-relic,
  .playbook-page .plan-doc .plan-cardset,
  .playbook-page .plan-doc .plan-guild,
  .playbook-page .plan-doc .claim,
  .playbook-page .plan-doc .pb-compact-slot,
  .playbook-page .plan-doc .pb-commentary-item,
  .playbook-page .plan-doc .pb-commentary-row { break-inside: avoid; page-break-inside: avoid; }
  .playbook-page .plan-doc .pb-metrics > div,
  .playbook-page .plan-doc .plan-stats > div,
  .playbook-page .plan-doc .pb-total-chip,
  .playbook-page .plan-doc .pb-sim-chip { box-shadow: none !important; }

  /* Printed ticks: blank by default, shown only when the option is enabled. */
  .playbook-page .pb-check svg { display: none !important; }
  .playbook-page .pb-check.is-done { background: #fbf8f1 !important; border-color: #5c4d36 !important; }
  .playbook-page .pb-phase-progress { display: none !important; }
  .playbook-page.is-print-ticks .pb-check svg { display: inline !important; }
  .playbook-page.is-print-ticks .pb-check.is-done { background: #efe3c9 !important; border-color: #7d5e22 !important; }
  .playbook-page.is-print-ticks .pb-phase-progress { display: flex !important; }
  .playbook-page.is-print-ticks .pb-check { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .playbook-page .pb-check { border-color: #5c4d36 !important; }
  .playbook-page.pb-ink .plan-doc,
  .playbook-page.pb-ink .plan-doc * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .playbook-page .plan-doc a { color: #7a4d12 !important; text-decoration: none !important; }
}
@media (prefers-reduced-motion: reduce) {
  .playbook-page .pb-toolbar *,
  .playbook-page .pb-pager *,
  .playbook-page .pb-rail *,
  .playbook-page .pb-rail *::before,
  .playbook-page .pb-rail *::after,
  .playbook-page .pb-inline-options *,
  .playbook-page .pb-options-sheet-layer *,
  .playbook-page .pb-export-sheet *,
  .playbook-page .pb-snapshot-chip * {
    animation: none !important;
    transition: none !important;
  }
}

/* ==========================================================================
   Parchment sheet styles (kept for screen + print fidelity)
   ========================================================================== */

/* Paper page overrides (screen + print, no fixed-height clipping) ------------ */
.playbook-page .plan-sheet-wrap { max-width: calc(var(--pb-paper-w) + 20px); }
.playbook-page .plan-doc.plan-page-sheet {
  width: var(--pb-paper-w);
  min-height: var(--pb-paper-h);
  height: auto;
  max-height: none;
  overflow: visible;
  padding: var(--pb-pad-y) var(--pb-pad-x);
  box-sizing: border-box;
  margin: 0 auto 16px;
}
.playbook-page .plan-doc.plan-page-sheet.is-continued { /* minimal continuation styling */ }
.playbook-page .plan-page-body { flex: 1 1 auto; min-width: 0; overflow: visible; }
.playbook-page .plan-page-foot { margin-top: auto; padding-top: 5px; }
.playbook-page .plan-page-foot-label { white-space: normal; overflow-wrap: anywhere; }
.playbook-page .plan-page-foot-meta { font-weight: 600; color: #42382a; }

.pb-section-lead { margin: 0 0 8px; padding-bottom: 6px; border-bottom: 1.5px solid #2f2a22; }
.pb-section-lead .plan-kicker { margin-bottom: 2px; }
.pb-section-lead h2 { font-family: var(--font-display, Georgia, serif); font-size: 21px; font-weight: 700; color: #1f1b17; line-height: 1.15; margin: 0 0 3px; }
.pb-section-lead p { margin: 0; font-size: 11px; line-height: 1.4; color: #6d5d44; max-width: 100%; }

/* Cover --------------------------------------------------------------------- */
.pb-cover-head { gap: 7px; margin-bottom: 8px; padding-bottom: 8px; position: relative; padding-right: 56px; }
.pb-cover-seal { position: absolute; top: 0; right: 0; pointer-events: none; }
.pb-partial-badge { border-color: #d3b67c !important; background: #f6ead0 !important; color: #6d4b10 !important; font-weight: 700; }
.pb-updated-chip {
  font-family: var(--font-mono); font-size: 11px; color: #5c4d36; border: 1px solid #d6cbb7; border-radius: 99px;
  background: #fbf8f1; padding: 2px 7px; white-space: nowrap;
}
.pb-cover-h2 {
  font-family: var(--font-display, Georgia, serif); font-size: 12.5px; font-weight: 700; color: #1f1b17;
  margin: 0 0 4px; padding-bottom: 2px; border-bottom: 1px solid #c2b497; line-height: 1.2;
}
.playbook-page .plan-page-sheet .pb-cover-h2 { font-size: 12.5px; margin: 0 0 4px; }
.pb-cover-strip { display: flex; flex-direction: column; gap: 6px; margin: 2px 0 6px; }
.pb-sprite-strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 5px; }
.pb-sprite-slot { display: flex; flex-direction: column; align-items: center; gap: 2px; border: 1px solid #d6cbb7; border-radius: 5px; background: #fbf8f1; padding: 4px 3px; min-width: 0; text-align: center; }
.pb-sprite-slot.is-empty { border-style: dashed; opacity: 0.7; }
.pb-sprite-empty { width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; border: 1px dashed #c2b497; color: #9a8a70; font-size: 14px; }
.pb-sprite-slot-label { font-family: var(--font-mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #7a6a50; }
.pb-sprite-slot-name { font-size: 11px; line-height: 1.15; color: #3a3227; overflow-wrap: anywhere; }
.pb-totals { display: flex; flex-wrap: wrap; gap: 4px; }
.pb-total-chip {
  display: inline-flex; align-items: baseline; gap: 4px; border: 1px solid #d6cbb7; border-radius: 4px;
  background: #f8f4ec; padding: 2px 6px; font-size: 11px; line-height: 1.3; color: #3a3227;
}
.pb-total-chip em { font-style: normal; font-family: var(--font-mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em; color: #7a6a50; }
.pb-total-chip strong { font-family: var(--font-mono); font-size: 11px; color: #1f1b17; }
.pb-toc { margin: 5px 0 6px; }
.pb-toc-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
.pb-toc-row {
  display: flex; align-items: baseline; gap: 5px; width: 100%; padding: 1.5px 0; border: 0; background: transparent;
  color: #2f2a22; font-family: var(--font-sans); font-size: 11px; line-height: 1.32; cursor: pointer; text-align: left;
}
.pb-toc-row:hover .pb-toc-label { text-decoration: underline; }
.pb-toc-label { font-weight: 600; }
.pb-toc-dots { flex: 1; border-bottom: 1px dotted #b9ab92; transform: translateY(-2px); min-width: 12px; }
.pb-toc-page { font-family: var(--font-mono); font-size: 11px; color: #5c4d36; white-space: nowrap; }
.pb-pilot-summary { margin: 5px 0 6px; }
.pb-pilot-key-notes { display: flex; flex-direction: column; gap: 4px; }
.pb-pilot-note, .pb-pilot-more-item {
  border-left: 2px solid #c9aa70; padding: 1px 0 1px 7px; display: flex; flex-direction: column; gap: 0.5px;
}
.pb-pilot-note .plan-label, .pb-pilot-more-item .plan-label { font-size: 11px; }
.pb-pilot-note p, .pb-pilot-more-item p { margin: 0; font-size: 11px; line-height: 1.36; color: #322b22; white-space: pre-wrap; overflow-wrap: anywhere; }
.pb-pilot-more-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 10px; }
.pb-overview { margin: 5px 0 4px; }
.pb-overview .plan-overview-table { font-size: 11px; line-height: 1.28; margin-top: 1px; }
.pb-overview .plan-overview-table th { font-size: 11px; padding: 2px 4px; }
.pb-overview .plan-overview-table td { padding: 2px 4px; }
.playbook-page .plan-overview-team { font-size: 11px; line-height: 1.36; margin-top: 4px; gap: 1px; }
.playbook-page .plan-overview-team strong { min-width: 78px; }
.playbook-page .plan-origin { font-size: 11px; line-height: 1.38; margin: 4px 0; overflow-wrap: anywhere; }
.playbook-page .plan-disclaimer { font-size: 11px; line-height: 1.38; margin: 2px 0 0; }
.playbook-page .plan-legality { padding: 6px 8px; gap: 3px; margin: 5px 0 6px; }
.playbook-page .plan-legality-head { font-size: 11px; }
.playbook-page .plan-legality-list { gap: 2px; }
.playbook-page .plan-issue { font-size: 11px; line-height: 1.32; }

/* Author commentary & macros ------------------------------------------------ */
.pb-commentary { display: flex; flex-direction: column; gap: 5px; }
.pb-commentary-head { margin: 0 0 1px; }
.pb-commentary-row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px 10px; break-inside: avoid; }
.pb-commentary-row.pb-commentary-pair { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pb-commentary-row.pb-commentary-pair:has(> .pb-commentary-item:only-child) { grid-template-columns: minmax(0, 1fr); }
.pb-commentary-item {
  border-left: 2px solid #c9aa70; padding: 1px 0 2px 7px; display: flex; flex-direction: column; gap: 1px; min-width: 0;
  break-inside: avoid;
}
.pb-commentary-item .plan-label { font-size: 11px; letter-spacing: 0.08em; }
.pb-commentary-item p { margin: 0; font-size: 11px; line-height: 1.38; color: #322b22; white-space: pre-wrap; overflow-wrap: anywhere; }
.playbook-page .plan-slot-notes { white-space: pre-wrap; overflow-wrap: anywhere; }
.playbook-page .pb-compact-notes { white-space: pre-wrap; overflow-wrap: anywhere; }

/* Compact party checklist cards --------------------------------------------- */
.pb-compact-slots { display: flex; flex-direction: column; gap: 6px; }
.pb-compact-slot {
  border: 1px solid #d6cbb7; border-radius: 5px; background: #fbf8f1; padding: 7px 9px;
  display: flex; flex-direction: column; gap: 3px; break-inside: avoid; min-width: 0;
}
.pb-compact-slot-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
.pb-slot-index {
  flex: none; font-family: var(--font-mono); font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
  color: #6f531b; border: 1px solid #d3bd90; background: #f4ead4; border-radius: 99px; padding: 2px 6px; white-space: nowrap;
}
.pb-compact-slot-title { min-width: 0; flex: 1; }
.pb-compact-slot-title h3 { font-family: var(--font-display, Georgia, serif); font-size: 13px; font-weight: 700; color: #1a1612; margin: 0 0 1px; line-height: 1.16; }
.pb-fusion-plus { color: #7a6a50; font-weight: 500; }
.pb-compact-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 6px; font-size: 11px; color: #6d5d44; line-height: 1.3; }
.pb-compact-stats { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 7px; font-size: 11px; color: #3a3227; line-height: 1.32; }
.pb-compact-stat-line em { font-style: normal; color: #6d5d44; }
.pb-compact-line { margin: 0; font-size: 11px; line-height: 1.34; color: #3a3227; overflow-wrap: anywhere; }
.pb-compact-line .plan-label { font-size: 11px; margin-right: 3px; }
.pb-compact-gems { display: flex; flex-wrap: wrap; gap: 2px 8px; align-items: baseline; }
.pb-compact-gem { white-space: normal; }

/* Team compact / full panels ------------------------------------------------ */
.pb-team-compact { display: flex; flex-direction: column; gap: 4px; font-size: 11px; line-height: 1.42; color: #3a3227; }
.pb-team-compact p { margin: 0; display: flex; gap: 7px; align-items: baseline; }
.pb-team-compact strong { flex: 0 0 118px; font-family: var(--font-mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #7a6a50; }
.pb-team-compact-wrap h2 { font-family: var(--font-display, Georgia, serif); font-size: 21px; color: #1f1b17; margin: 0 0 6px; }
.playbook-page .plan-page-sheet .plan-panel { padding: 6px 8px 7px; gap: 4px; margin-top: 4px; }
.playbook-page .plan-page-sheet .plan-panel-head h3 { font-size: 13px; }
.playbook-page .plan-page-sheet .plan-panel-head h4 { font-size: 12.5px; }
.playbook-page .plan-page-sheet .plan-panel-meta,
.playbook-page .plan-page-sheet .plan-prose,
.playbook-page .plan-page-sheet .plan-rule-note { font-size: 11px; line-height: 1.35; }
.playbook-page .plan-page-sheet .plan-table th { font-size: 11px; padding: 3px 5px; }
.playbook-page .plan-page-sheet .plan-table td { font-size: 11px; padding: 3px 5px; line-height: 1.32; }
.playbook-page .plan-page-sheet .plan-relic-meta { font-size: 11px; gap: 2px 10px; }
.playbook-page .plan-page-sheet .plan-effect-list li { font-size: 11px; }
.playbook-page .plan-page-sheet .plan-tier-list li { font-size: 11px; padding: 3px 5px; }
.playbook-page .plan-page-sheet .plan-anoint-text { font-size: 11px; }
.playbook-page .plan-page-sheet .plan-guild-meta,
.playbook-page .plan-page-sheet .plan-guild-bonuses,
.playbook-page .plan-page-sheet .plan-guild-unlock { font-size: 11px; }

/* Route & shopping checklist ------------------------------------------------ */
.pb-phase-head { border-left: 3px solid #7d5e22; padding: 1px 0 2px 6px; margin-bottom: 3px; }
.pb-phase-title { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.pb-phase-title h3 { font-family: var(--font-display, Georgia, serif); font-size: 13px; margin: 0; color: #1f1b17; line-height: 1.18; }
.pb-phase-band { font-family: var(--font-mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #7d5e22; border: 1px solid #c2b497; border-radius: 3px; padding: 0 4px; white-space: nowrap; }
.pb-phase-summary { margin: 1px 0 0; font-size: 11px; line-height: 1.32; color: #5c4d36; }
.pb-milestones { margin: 1px 0 0; font-size: 11px; line-height: 1.3; color: #73644d; }
.pb-phase-progress { display: flex; align-items: center; gap: 6px; margin-top: 3px; font-family: var(--font-mono); font-size: 11px; color: #6d5d44; }
.pb-phase-progress .pb-progress-track { max-width: 140px; height: 4px; background: rgba(92, 77, 54, 0.16); }
.pb-phase-progress .pb-progress-fill { background: #7d5e22; }
.pb-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.pb-step-row, .pb-shop-row { cursor: pointer; border-radius: 2px; }
.pb-step-row:hover, .pb-shop-row:hover { background: rgba(125, 94, 34, 0.06); }
.pb-step-row { display: flex; align-items: flex-start; gap: 4px; padding: 1.7px 2px; border-bottom: 1px dotted #e0d6c4; font-size: 11px; line-height: 1.3; break-inside: avoid; }
.pb-step-row:last-child { border-bottom: 0; }
.pb-step-no { flex: none; width: 19px; text-align: right; font-family: var(--font-mono); font-size: 11px; color: #7d6d55; padding-top: 2px; }
.pb-step-main { min-width: 0; flex: 1 1 auto; }
.pb-step-main strong { font-weight: 650; color: #1f1b17; }
.pb-step-meta { display: inline; color: #5c4d36; font-size: 11px; }
.pb-step-meta > span + span::before { content: " · "; color: #9a8a70; }
.pb-step-meta > span { white-space: normal; }
.pb-check {
  width: 14px; height: 14px; flex: none; margin-top: 1px; padding: 0;
  border: 1.4px solid #5c4d36; border-radius: 2px; background: #fbf8f1; color: #2f6b3f;
  display: inline-flex; align-items: center; justify-content: center; cursor: pointer; line-height: 1;
}
.pb-check.is-done { background: #efe3c9; border-color: #7d5e22; }
.pb-check:hover { border-color: #2f2a22; }
.pb-check:focus-visible { outline: 2px solid #7d5e22; outline-offset: 1px; }
.pb-route-block + .pb-route-block { margin-top: 6px; }
.pb-shop-block + .pb-shop-block { margin-top: 6px; }
.pb-shop-cat { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 11px; margin: 0 0 2px; padding-bottom: 2px; border-bottom: 1px solid #2f2a22; color: #1f1b17; }
.pb-shop-cat span { font-family: var(--font-mono); font-size: 11px; font-weight: 500; color: #73644d; }
.pb-shop-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.pb-shop-row { display: grid; grid-template-columns: 14px minmax(0, 1.15fr) auto minmax(0, 1.55fr); gap: 5px; align-items: start; padding: 1.8px 2px; border-bottom: 1px dotted #e0d6c4; font-size: 11px; line-height: 1.32; break-inside: avoid; }
.pb-shop-row:last-child { border-bottom: 0; }
.pb-shop-name { font-weight: 650; color: #1f1b17; overflow-wrap: anywhere; }
.pb-shop-qty { font-family: var(--font-mono); font-size: 11px; color: #42382a; white-space: nowrap; padding-top: 1px; }
.pb-shop-where { color: #5c4d36; overflow-wrap: anywhere; font-size: 11px; }

/* Sources ------------------------------------------------------------------- */
.plan-source-group-title { font-size: 15px; }
.plan-source-item.is-compact { margin: 0 0 4px; padding: 0 0 3px; border-bottom: 1px solid #e0d6c4; break-inside: avoid; }
.plan-source-item.is-compact h4 { font-size: 11px; margin: 0 0 1px; color: #1f1b17; }
.plan-compact-claims { margin: 0; padding: 0 0 0 13px; display: flex; flex-direction: column; gap: 1px; font-size: 11px; line-height: 1.32; color: #3a3227; }
.plan-compact-claims li::marker { color: #7a5c10; }
.plan-compact-claims li.is-unknown { color: #6d5d44; }
.plan-compact-ev { color: #73644d; font-family: var(--font-mono); font-size: 11px; }
.pb-cite-num { font-family: var(--font-mono); font-size: 11px; font-weight: 700; color: #6d4b10; background: #f0e2c4; border: 1px solid #ddc896; border-radius: 3px; padding: 0 3px; margin-right: 2px; }
.plan-source-item.is-full { margin-top: 6px; }
.plan-source-item.is-full .plan-source-item-title { font-size: 11px; margin: 0 0 3px; border-bottom: 1px solid #d6cbb7; padding-bottom: 2px; }
.pb-full-claim-list { gap: 5px; }
.pb-full-claim { padding: 6px 8px 6px !important; }
.pb-full-claim .claim-label { font-size: 11px; }
.pb-full-claim .claim-detail { font-size: 11px; }
.pb-full-claim .claim-kind { font-size: 11px; }
.pb-full-claim .claim-meta { font-size: 11px; }
.pb-full-claim .conf-badge { font-size: 11px; }
.pb-claim-foot { display: flex; flex-wrap: wrap; gap: 3px 8px; align-items: baseline; }
.pb-claim-url { font-family: var(--font-mono); font-size: 11px; color: #5c4d36; overflow-wrap: anywhere; }

/* Simulator summary --------------------------------------------------------- */
.pb-sim-strip { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 7px; }
.pb-sim-chip { display: inline-flex; align-items: baseline; gap: 4px; border: 1px solid #d6cbb7; border-radius: 4px; background: #fbf8f1; padding: 2px 6px; font-size: 11px; line-height: 1.3; color: #3a3227; }
.pb-sim-chip em { font-style: normal; font-family: var(--font-mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em; color: #7a6a50; }
.pb-sim-chip strong { font-size: 11px; font-weight: 600; color: #1f1b17; }
.pb-metrics { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 5px; margin: 4px 0 8px; }
.pb-metrics > div { border: 1px solid #c2b497; border-radius: 3px; background: #fbf8f1; padding: 5px 6px; min-width: 0; }
.pb-metrics span { display: block; font-family: var(--font-mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #6d5d44; }
.pb-metrics strong { display: block; font-size: 15px; line-height: 1.2; color: #1f1b17; overflow-wrap: anywhere; }
.pb-metrics em { display: block; font-style: normal; font-size: 11px; color: #6d5d44; line-height: 1.3; margin-top: 1px; }
.pb-num-table td { text-align: left !important; }
.pb-subhead { font-family: var(--font-display, Georgia, serif); font-size: 12px; margin: 7px 0 3px; }
.pb-breakdown { display: flex; flex-direction: column; gap: 2px; font-size: 11px; }
.pb-breakdown > div { display: flex; justify-content: space-between; gap: 8px; border-bottom: 1px dotted #e0d6c4; padding-bottom: 1px; }
.pb-breakdown em { font-style: normal; font-family: var(--font-mono); font-size: 11px; color: #42382a; white-space: nowrap; }
.pb-cov-note { margin: 3px 0 0; font-size: 11px; line-height: 1.38; color: #6d5d44; overflow-wrap: anywhere; }
.pb-cov-note strong { color: #42382a; }
.pb-cov-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
.pb-cov-list li { margin: 0; }
.pb-assumptions { margin: 1px 0 0; padding-left: 15px; display: flex; flex-direction: column; gap: 1px; font-size: 11px; line-height: 1.38; color: #5c4d36; }
.pb-assumptions li { margin: 0; overflow-wrap: anywhere; }
.pb-assumption-meta { color: #7a6a50; font-size: 11px; }
.pb-assumption-cat-title { font-size: 11px; margin: 5px 0 2px; }
.pb-turnlog { margin: 0; padding-left: 20px; font-family: var(--font-mono); font-size: 11px; line-height: 1.4; color: #42382a; }
.pb-turnlog li { overflow-wrap: anywhere; margin-bottom: 1px; }

/* v4.2 benchmark / scenarios / optimizer blocks ------------------------------ */
.pb-v42-cap { font-family: var(--font-mono); font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #6d5d44; }
.pb-v42-cap-gap { display: block; margin-top: 5px; }
.pb-v42-note { margin: 0; font-size: 11px; line-height: 1.38; color: #6d5d44; overflow-wrap: anywhere; }
.pb-v42-chips { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 3px; }
.pb-v42-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border: 1px solid #d6cbb7;
  border-radius: 3px;
  background: #fbf8f1;
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.3;
  color: #42382a;
  white-space: nowrap;
}
.pb-v42-chip.is-proxy { border-color: #d3b67c; background: #f6ead0; color: #6d4b10; }
.pb-v42-chip.is-data { border-color: #b9c9ac; background: #f1f6ee; color: #2f5a3a; }
.pb-v42-chip.is-default { border-color: #7d5e22; background: #efe3c9; color: #5a4414; font-weight: 700; }
.pb-v42-chip.is-objective { border-color: #b9a8d6; background: #f4f0fa; color: #4d3c72; }
.pb-v42-chip.is-gear { border-color: #7d5e22; background: #efe3c9; color: #5a4414; font-weight: 700; }
.pb-v42-context { display: flex; flex-direction: column; gap: 5px; margin: 0 0 6px; }
.pb-v42-assume {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 3px 6px;
  padding: 4px 6px;
  border: 1px solid #c2b497;
  border-radius: 3px;
  background: #fbf8f1;
}
.pb-v42-assume-text { font-size: 11px; line-height: 1.38; color: #3a3227; flex: 1 1 220px; min-width: 0; }
.pb-v42-assume-meta { font-family: var(--font-mono); font-size: 11px; line-height: 1.35; color: #6d5d44; flex: 1 1 100%; }
.pb-v42-inst {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 5px 6px;
  border: 1px solid #c2b497;
  border-radius: 3px;
  background: #fbf8f1;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pb-v42-inst-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 7px; }
.pb-v42-inst-head strong { font-family: var(--font-mono); font-size: 13px; color: #1f1b17; }
.pb-v42-status { font-family: var(--font-mono); font-size: 11px; color: #5c4d36; }
.pb-v42-status.is-partial { color: #8a5a12; }
.pb-v42-inst-scale { display: flex; gap: 3px; }
.pb-v42-inst-dot { display: block; flex: 1 1 0; height: 6px; border-radius: 99px; border: 1px solid #d6cbb7; background: #efe9dc; }
.pb-v42-inst-dot.is-below { background: #d9bf8a; border-color: #c9aa70; }
.pb-v42-inst-dot.is-on { background: #7d5e22; border-color: #7d5e22; }

.pb-v42-chart {
  margin: 2px 0 6px;
  padding: 5px 6px;
  border: 1px solid #c2b497;
  border-radius: 3px;
  background: #fbf8f1;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pb-v42-chart-legend { display: flex; flex-wrap: wrap; gap: 3px 10px; margin-bottom: 3px; font-family: var(--font-mono); font-size: 11px; color: #5c4d36; }
.pb-v42-chart-legend span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.pb-v42-chart-legend i { display: inline-block; width: 9px; height: 3px; border-radius: 2px; }
.pb-v42-chart-legend .is-enemy i { background: #b4533f; }
.pb-v42-chart-legend .is-team i { background: #2f6b3f; }
.pb-v42-chart-legend .is-wave { color: #7a6a50; }
.pb-v42-svg { display: block; width: 100%; height: auto; }
.pb-v42-grid { stroke: #e0d6c4; stroke-width: 1.2; }
.pb-v42-axis { fill: #7a6a50; font-family: var(--font-mono); font-size: 11px; }
.pb-v42-line { fill: none; stroke-width: 2.8; stroke-linejoin: round; stroke-linecap: round; }
.pb-v42-line.is-enemy { stroke: #b4533f; }
.pb-v42-line.is-team { stroke: #2f6b3f; }
.pb-v42-dot.is-enemy { fill: #b4533f; }
.pb-v42-dot.is-team { fill: #2f6b3f; }

.pb-breakdown.pb-v42-breakdown > .pb-v42-break-row {
  display: grid;
  grid-template-columns: minmax(86px, 150px) minmax(0, 1fr) auto;
  align-items: center;
  gap: 3px 8px;
  justify-content: initial;
}
.pb-v42-break-row > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #3a3227; }
.pb-v42-break-track { display: block; height: 5px; border-radius: 99px; background: #efe9dc; border: 1px solid #e0d6c4; overflow: hidden; }
.pb-v42-break-track > span { display: block; height: 100%; border-radius: inherit; background: #8a6a2f; }

.pb-v42-ladder {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 2px 0 6px;
  padding: 5px 6px;
  border: 1px solid #c2b497;
  border-radius: 3px;
  background: #fbf8f1;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pb-v42-ladder-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; }
.pb-v42-ladder-track { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
.pb-v42-ladder-step {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 4px 5px;
  border: 1px solid #d6cbb7;
  border-radius: 3px;
  background: #fffdf8;
}
.pb-v42-ladder-step.is-missing { border-style: dashed; opacity: 0.75; }
.pb-v42-ladder-step-head { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.pb-v42-ladder-num {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  flex: none;
  border-radius: 99px;
  border: 1px solid #c9aa70;
  background: #efe3c9;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  color: #5a4414;
}
.pb-v42-ladder-step-head strong { font-size: 11.5px; color: #1f1b17; }
.pb-v42-ladder-rd { margin-left: auto; font-family: var(--font-mono); font-size: 11px; color: #6d5d44; white-space: nowrap; }
.pb-v42-ladder-name { font-size: 12px; font-weight: 600; color: #2f2a22; line-height: 1.25; overflow-wrap: anywhere; }
.pb-v42-ladder-tags { display: flex; flex-wrap: wrap; gap: 2px 3px; }
.pb-v42-ladder-desc { font-size: 11px; line-height: 1.34; color: #6d5d44; overflow-wrap: anywhere; }
.pb-v42-notes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; font-size: 11px; line-height: 1.36; color: #6d5d44; }
.pb-v42-notes li { overflow-wrap: anywhere; }

.pb-v42-presets {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 2px 0 6px;
  padding: 5px 6px;
  border: 1px solid #c2b497;
  border-radius: 3px;
  background: #fbf8f1;
}
.pb-v42-presets-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; }
.pb-v42-preset-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; }
.pb-v42-preset {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  padding: 4px 5px;
  border: 1px solid #d6cbb7;
  border-radius: 3px;
  background: #fffdf8;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pb-v42-preset.is-default { border-color: #7d5e22; }
.pb-v42-preset-head { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 4px; }
.pb-v42-preset-head strong { font-size: 12px; color: #1f1b17; }
.pb-v42-preset-opt, .pb-v42-preset-sac { margin: 0; font-size: 11px; line-height: 1.34; overflow-wrap: anywhere; }
.pb-v42-preset-opt { color: #2f5a3a; }
.pb-v42-preset-sac { color: #7a4a24; }
.pb-v42-preset-foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 6px; font-family: var(--font-mono); font-size: 11px; color: #7a6a50; }
.pb-v42-preset-flags { color: #6d4b10; }

.pb-v42-ref { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin: 2px 0 6px; }
.pb-v42-ref-col { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.pb-v42-ref-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.pb-v42-ref-list li { display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 5px; align-items: baseline; font-size: 11px; line-height: 1.36; }
.pb-v42-ref-list strong { font-size: 11px; color: #2f2a22; }
.pb-v42-ref-list span { color: #5c4d36; overflow-wrap: anywhere; }
.pb-v42-stage-list { display: flex; flex-direction: column; gap: 2px; }
.pb-v42-stage { display: flex; flex-direction: column; gap: 0; padding-bottom: 2px; border-bottom: 1px dotted #e0d6c4; }
.pb-v42-stage strong { font-size: 11.5px; color: #2f2a22; }
.pb-v42-stage em { font-style: normal; font-family: var(--font-mono); font-size: 11px; color: #6d5d44; }
.pb-v42-stage span { font-size: 11px; line-height: 1.34; color: #6d5d44; overflow-wrap: anywhere; }

/* Notes / editor / colophon ------------------------------------------------- */
.pb-note-block { margin-bottom: 6px; }
.pb-note-block h3 { font-family: var(--font-display, Georgia, serif); font-size: 12px; margin: 0 0 2px; color: #1f1b17; border-bottom: 1px solid #c2b497; padding-bottom: 1px; }
.pb-note-block p { margin: 0 0 3px; font-size: 11px; line-height: 1.42; color: #3a3227; white-space: pre-line; overflow-wrap: anywhere; }
.pb-optimizer-list { margin: 0; padding-left: 15px; display: flex; flex-direction: column; gap: 1px; font-size: 11px; line-height: 1.38; color: #42382a; }
.pb-notes-editor { border: 1px dashed #c2b497; border-radius: 5px; background: #fbf8f1; padding: 6px 8px; display: flex; flex-direction: column; gap: 4px; margin-bottom: 6px; }
.pb-notes-editor-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.pb-notes-saved { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; color: #2f6b3f; }
.pb-notes-hint { font-size: 11px; color: #6d5d44; }
.pb-notes-textarea { font-size: 11px; line-height: 1.4; width: 100%; resize: vertical; }
.pb-notes-actions { display: flex; gap: 4px; flex-wrap: wrap; }
.pb-notes-actions .btn { min-height: 26px; padding: 2px 8px; font-size: 11px; }
.pb-colophon {
  margin-top: 10px; padding-top: 6px; border-top: 1.5px solid #2f2a22;
  font-size: 11px; line-height: 1.4; color: #5c4d36; break-inside: avoid;
}
.pb-colophon-list { margin: 0; display: flex; flex-direction: column; gap: 1.5px; }
.pb-colophon-list > div { display: flex; gap: 6px; align-items: baseline; }
.pb-colophon-list dt { flex: 0 0 82px; font-family: var(--font-mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #7a6a50; }
.pb-colophon-list dd { margin: 0; flex: 1; min-width: 0; overflow-wrap: anywhere; }

/* Ink-friendly mode --------------------------------------------------------- */
.playbook-page.pb-ink .plan-doc {
  --paper: #fff;
  --paper-2: #fff;
  --paper-3: #f4f4f4;
  --paper-line: #c8c8c8;
  --paper-line-strong: #8f8f8f;
  --gold: #222;
  --gold-bright: #111;
  --success: #111;
  --warning: #333;
  --danger: #111;
  --info: #333;
  --violet: #333;
  background: #fff !important;
  background-image: none !important;
  color: #111 !important;
}
.playbook-page.pb-ink .plan-doc * { box-shadow: none !important; }
.playbook-page.pb-ink .plan-doc .plan-legality,
.playbook-page.pb-ink .plan-doc .plan-panel,
.playbook-page.pb-ink .plan-doc .plan-slot,
.playbook-page.pb-ink .plan-doc .plan-trait,
.playbook-page.pb-ink .plan-doc .plan-mat,
.playbook-page.pb-ink .plan-doc .plan-anoint,
.playbook-page.pb-ink .plan-doc .plan-relic,
.playbook-page.pb-ink .plan-doc .plan-cardset,
.playbook-page.pb-ink .plan-doc .plan-guild,
.playbook-page.pb-ink .plan-doc .pb-compact-slot,
.playbook-page.pb-ink .plan-doc .pb-total-chip,
.playbook-page.pb-ink .plan-doc .pb-sim-chip,
.playbook-page.pb-ink .plan-doc .pb-sprite-slot,
.playbook-page.pb-ink .plan-doc .pb-metrics > div,
.playbook-page.pb-ink .plan-doc .plan-stats > div,
.playbook-page.pb-ink .plan-doc .plan-stats > div.is-total,
.playbook-page.pb-ink .plan-doc .plan-table th,
.playbook-page.pb-ink .plan-doc .claim {
  background: #fff !important;
  border-color: #999 !important;
  color: #111 !important;
}
.playbook-page.pb-ink .plan-doc .mini-tag,
.playbook-page.pb-ink .plan-doc .conf-badge,
.playbook-page.pb-ink .plan-doc .pill,
.playbook-page.pb-ink .plan-doc .plan-pill-muted,
.playbook-page.pb-ink .plan-doc .plan-spec-pill,
.playbook-page.pb-ink .plan-doc .approved-badge,
.playbook-page.pb-ink .plan-doc .plan-spec-pill-abbr,
.playbook-page.pb-ink .plan-doc .pb-cite-num,
.playbook-page.pb-ink .plan-doc .plan-slot-no,
.playbook-page.pb-ink .plan-doc .plan-inline-badge,
.playbook-page.pb-ink .plan-doc .plan-count-pill,
.playbook-page.pb-ink .plan-doc .plan-rank-badge,
.playbook-page.pb-ink .plan-doc .plan-home-spec {
  background: #fff !important;
  color: #111 !important;
  border-color: #999 !important;
}
.playbook-page.pb-ink .plan-doc a { color: #111 !important; }
.playbook-page.pb-ink .plan-doc .plan-prose,
.playbook-page.pb-ink .plan-doc .plan-rule-note,
.playbook-page.pb-ink .plan-doc .pb-cov-note,
.playbook-page.pb-ink .plan-doc .pb-assumptions,
.playbook-page.pb-ink .plan-doc .plan-muted-inline,
.playbook-page.pb-ink .plan-doc .plan-muted-line,
.playbook-page.pb-ink .plan-doc .plan-origin,
.playbook-page.pb-ink .plan-doc .plan-disclaimer,
.playbook-page.pb-ink .plan-doc .pb-compact-line,
.playbook-page.pb-ink .plan-doc .pb-pilot-note p,
.playbook-page.pb-ink .plan-doc .pb-pilot-more-item p,
.playbook-page.pb-ink .plan-doc .pb-commentary-item p { color: #222 !important; }
.playbook-page.pb-ink .plan-doc .pb-progress-fill { background: #333 !important; }
.playbook-page.pb-ink .plan-doc .plan-legality.is-ok,
.playbook-page.pb-ink .plan-doc .plan-legality.is-warn,
.playbook-page.pb-ink .plan-doc .plan-legality.is-error { background: #fff !important; border-color: #777 !important; }
.playbook-page.pb-ink .plan-doc .plan-legality-head { color: #111 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-inst,
.playbook-page.pb-ink .plan-doc .pb-v42-assume,
.playbook-page.pb-ink .plan-doc .pb-v42-ladder,
.playbook-page.pb-ink .plan-doc .pb-v42-ladder-step,
.playbook-page.pb-ink .plan-doc .pb-v42-presets,
.playbook-page.pb-ink .plan-doc .pb-v42-preset,
.playbook-page.pb-ink .plan-doc .pb-v42-chart,
.playbook-page.pb-ink .plan-doc .pb-v42-chip {
  background: #fff !important;
  border-color: #999 !important;
  color: #111 !important;
}
.playbook-page.pb-ink .plan-doc .pb-v42-chip.is-proxy,
.playbook-page.pb-ink .plan-doc .pb-v42-chip.is-data,
.playbook-page.pb-ink .plan-doc .pb-v42-chip.is-default,
.playbook-page.pb-ink .plan-doc .pb-v42-chip.is-objective,
.playbook-page.pb-ink .plan-doc .pb-v42-chip.is-gear { background: #fff !important; border-color: #777 !important; color: #111 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-note,
.playbook-page.pb-ink .plan-doc .pb-v42-status,
.playbook-page.pb-ink .plan-doc .pb-v42-assume-text,
.playbook-page.pb-ink .plan-doc .pb-v42-assume-meta,
.playbook-page.pb-ink .plan-doc .pb-v42-ladder-desc,
.playbook-page.pb-ink .plan-doc .pb-v42-preset-opt,
.playbook-page.pb-ink .plan-doc .pb-v42-preset-sac,
.playbook-page.pb-ink .plan-doc .pb-v42-preset-foot,
.playbook-page.pb-ink .plan-doc .pb-v42-ref-list span,
.playbook-page.pb-ink .plan-doc .pb-v42-stage span,
.playbook-page.pb-ink .plan-doc .pb-v42-notes { color: #222 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-status.is-partial { color: #222 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-break-track { background: #eee !important; border-color: #999 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-break-track > span { background: #444 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-inst-dot { background: #eee !important; border-color: #999 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-inst-dot.is-on,
.playbook-page.pb-ink .plan-doc .pb-v42-inst-dot.is-below { background: #444 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-line.is-enemy,
.playbook-page.pb-ink .plan-doc .pb-v42-line.is-team { stroke: #222 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-dot.is-enemy,
.playbook-page.pb-ink .plan-doc .pb-v42-dot.is-team { fill: #222 !important; }
.playbook-page.pb-ink .plan-doc .pb-v42-chart-legend .is-enemy i,
.playbook-page.pb-ink .plan-doc .pb-v42-chart-legend .is-team i { background: #222 !important; }


@media (max-width: 1050px) {
  .pb-metrics { grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); }
}

@media (max-width: 720px) {
  .pb-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pb-v42-ref, .pb-v42-ladder-track, .pb-v42-preset-grid { grid-template-columns: minmax(0, 1fr); }
  .pb-v42-ref-list li { grid-template-columns: 72px minmax(0, 1fr); }
  .pb-v42-ladder-desc { display: block; }
  .pb-pilot-more-list { grid-template-columns: 1fr; }
  .pb-commentary-row.pb-commentary-pair { grid-template-columns: minmax(0, 1fr); }
  .pb-shop-row { grid-template-columns: 17px minmax(0, 1fr) auto; gap: 6px; padding: 6px 2px; font-size: 12px; min-height: 40px; align-items: center; }
  .pb-shop-where { grid-column: 2 / 4; font-size: 11px; }
  .pb-shop-qty { font-size: 11px; }
  .pb-step-row { font-size: 12px; padding: 7px 2px; gap: 7px; min-height: 40px; align-items: flex-start; }
  .pb-check { width: 22px; height: 22px; margin-top: 0; }
  .pb-step-no { width: 24px; font-size: 11px; padding-top: 3px; }
  .pb-check svg { width: 13px; height: 13px; }
  .pb-step-meta { font-size: 11px; }
  .pb-phase-title h3 { font-size: 15px; }
  .pb-phase-summary { font-size: 12px; }
  .pb-milestones { font-size: 11px; }
  .pb-phase-progress { font-size: 11px; }
  .pb-compact-slot { padding: 9px; gap: 5px; }
  .pb-compact-slot-title h3 { font-size: 15px; }
  .pb-compact-tags { font-size: 11.5px; }
  .pb-compact-stats, .pb-compact-line { font-size: 12px; line-height: 1.42; }
  .pb-total-chip { font-size: 11px; }
  .pb-total-chip strong { font-size: 11px; }
  .pb-total-chip em { font-size: 11px; }
  .pb-toc-row { font-size: 13px; min-height: 36px; align-items: center; }
  .pb-toc-page { font-size: 12px; }
  .pb-sprite-strip { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .pb-sprite-slot-name { font-size: 11px; }
  .pb-sprite-slot-label { font-size: 11px; }

  /* Folded sheets / accordion */
  .pb-sheet-toggle {
    display: inline-flex; align-items: center; gap: 4px; align-self: flex-start;
    border: 1px solid var(--border); background: var(--panel); color: var(--ink-soft);
    border-radius: 99px; font-family: var(--font-sans); font-size: 11px; padding: 6px 9px; min-height: 36px; margin-bottom: 8px; cursor: pointer;
  }
  .playbook-page .plan-doc.plan-page-sheet.is-collapsed .plan-page-body { display: none; }
  .playbook-page .plan-doc.plan-page-sheet.is-collapsed { min-height: 0; }
}

/* Screen-only mobile guard: long sheet badge text wraps instead of widening the page (print rules untouched). */
@media screen and (max-width: 820px) {
  .playbook-page .plan-page-sheet .plan-head-badges { max-width: 100%; }
  .playbook-page .plan-page-sheet .plan-head-badges .plan-pill-muted {
    white-space: normal;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
}

/* Tablet/mobile on-screen sheet typography (print rules untouched) ---------- */
@media screen and (max-width: 820px) {
  .playbook-page .plan-doc.plan-page-sheet {
    width: 100% !important; max-width: 100%; min-height: 0; height: auto;
    padding: 16px 13px 14px; font-size: 12.5px; line-height: 1.48; border-radius: 4px;
  }
  .playbook-page .plan-page-sheet .plan-doc-eyebrow,
  .playbook-page .plan-page-sheet .plan-kicker { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-pill-muted { font-size: 11px; }
  .playbook-page .plan-page-sheet .approved-badge { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-label { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-issue { font-size: 11px; line-height: 1.4; }
  .playbook-page .plan-page-sheet .plan-disclaimer { font-size: 11.5px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .plan-origin { font-size: 11px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .plan-section-sub { font-size: 11.5px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .pb-section-lead h2 { font-size: 21px; }
  .playbook-page .plan-page-sheet .pb-section-lead p { font-size: 11.5px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .pb-cover-h2 { font-size: 15px; }
  .playbook-page .plan-page-sheet .pb-pilot-note p,
  .playbook-page .plan-page-sheet .pb-pilot-more-item p { font-size: 11.5px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .pb-commentary-item p { font-size: 11.5px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .pb-commentary-item .plan-label { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-slot-no { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-stats dt { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-stats dd { font-size: 13px; }
  .playbook-page .plan-page-sheet .plan-slot-id h3 { font-size: 18px; }
  .playbook-page .plan-page-sheet .plan-slot-tags,
  .playbook-page .plan-page-sheet .plan-fusion,
  .playbook-page .plan-page-sheet .plan-fusion-main,
  .playbook-page .plan-page-sheet .plan-fusion-trait { font-size: 11.5px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .plan-trait-tag { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-trait-name { font-size: 12px; }
  .playbook-page .plan-page-sheet .plan-trait-text { font-size: 11.5px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .plan-panel-head h3,
  .playbook-page .plan-page-sheet .plan-panel-head h4 { font-size: 14px; }
  .playbook-page .plan-page-sheet .plan-panel-meta,
  .playbook-page .plan-page-sheet .plan-prose,
  .playbook-page .plan-page-sheet .plan-rule-note { font-size: 11px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .plan-mat-slot { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-mat-main { font-size: 11.5px; }
  .playbook-page .plan-page-sheet .plan-mat-text { font-size: 11px; line-height: 1.42; }
  .playbook-page .plan-page-sheet .plan-cost-line { font-size: 11.5px; }
  .playbook-page .plan-page-sheet .plan-gem-table,
  .playbook-page .plan-page-sheet .plan-panel table,
  .playbook-page .plan-page-sheet .plan-perk-table,
  .playbook-page .plan-page-sheet .plan-kv-list { font-size: 11.5px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .plan-overview-table { font-size: 11.5px; line-height: 1.4; }
  .playbook-page .plan-page-sheet .plan-overview-table th { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-overview-team { font-size: 11.5px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .plan-compact-claims { font-size: 11px; line-height: 1.42; }
  .playbook-page .plan-page-sheet .plan-compact-ev { font-size: 11px; }
  .playbook-page .plan-page-sheet .mini-tag,
  .playbook-page .plan-page-sheet .conf-badge,
  .playbook-page .plan-page-sheet .pill { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-page-foot { font-size: 11px; }
  .playbook-page .plan-page-sheet .plan-page-foot-label { white-space: normal; overflow-wrap: anywhere; line-height: 1.25; }
  .playbook-page .plan-page-sheet .pb-phase-band,
  .playbook-page .plan-page-sheet .pb-step-no,
  .playbook-page .plan-page-sheet .pb-shop-cat span { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-phase-summary { font-size: 11.5px; line-height: 1.42; }
  .playbook-page .plan-page-sheet .pb-milestones { font-size: 11px; line-height: 1.4; }
  .playbook-page .plan-page-sheet .pb-step-row { font-size: 11.5px; line-height: 1.42; padding: 4px 2px; }
  .playbook-page .plan-page-sheet .pb-step-meta { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-shop-cat { font-size: 12.5px; }
  .playbook-page .plan-page-sheet .pb-shop-row { font-size: 11.5px; line-height: 1.42; padding: 4px 2px; }
  .playbook-page .plan-page-sheet .pb-shop-qty,
  .playbook-page .plan-page-sheet .pb-shop-where { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-note-block h3 { font-size: 13.5px; }
  .playbook-page .plan-page-sheet .pb-note-block p { font-size: 11.5px; line-height: 1.48; }
  .playbook-page .plan-page-sheet .pb-metrics span { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-metrics em { font-size: 11px; line-height: 1.38; }
  .playbook-page .plan-page-sheet .pb-metrics strong { font-size: 16px; }
  .playbook-page .plan-page-sheet .pb-subhead { font-size: 13px; }
  .playbook-page .plan-page-sheet .pb-breakdown { font-size: 11.5px; }
  .playbook-page .plan-page-sheet .pb-breakdown em { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-cov-note,
  .playbook-page .plan-page-sheet .pb-assumptions { font-size: 11px; line-height: 1.45; }
  .playbook-page .plan-page-sheet .pb-check { width: 20px; height: 20px; }
  .playbook-page .plan-page-sheet .plan-overview-table { display: block; overflow-x: auto; }
  .playbook-page .plan-page-sheet .plan-panel { overflow-x: auto; }
  .playbook-page .plan-page-sheet .pb-team-compact { font-size: 12px; }
  .playbook-page .plan-page-sheet .pb-team-compact strong { font-size: 11px; flex-basis: 112px; }
  .playbook-page .plan-page-sheet .pb-sim-chip { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-sim-chip strong { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-sim-chip em { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-colophon { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-colophon-list dt { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-claim-url { font-size: 11px; }
  .playbook-page .plan-page-sheet .pb-notes-textarea { font-size: 12px; }
  .playbook-page .plan-page-sheet .pb-notes-actions .btn { min-height: 38px; font-size: 12px; padding: 4px 10px; }
  .playbook-page .plan-page-foot { grid-template-columns: minmax(0, 1fr) auto; }
  .playbook-page .plan-page-foot-meta { display: none; }
}

/* "At a glance" on phones: stack each slot as a legible label/value card.
   Screen-only so the desktop/print table and exported print layout are untouched. */
/* Long sheet tags must wrap on phones instead of widening the page (screen only; print untouched). */
@media screen and (max-width: 720px) {
  .playbook-page .plan-page-sheet .pb-compact-tags { min-width: 0; max-width: 100%; }
  .playbook-page .plan-page-sheet .pb-compact-tags > * { min-width: 0; max-width: 100%; }
  .playbook-page .plan-page-sheet .pb-compact-tags .mini-tag,
  .playbook-page .plan-page-sheet .pb-compact-tags .pill {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .playbook-page .plan-page-sheet .pb-shop-qty {
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: right;
  }
  .playbook-page .plan-page-sheet .pb-shop-row { min-width: 0; }

  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table {
    display: block;
    overflow: visible;
    width: 100%;
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.42;
  }
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table thead { display: none; }
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table,
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table tbody,
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table tr,
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table td { display: block; width: auto; }
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table tbody { display: flex; flex-direction: column; gap: 7px; }
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table tr {
    border: 1px solid #d6cbb7;
    border-radius: 4px;
    background: #fbf8f1;
    padding: 7px 9px 8px;
  }
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table td {
    position: relative;
    min-height: 20px;
    padding: 2px 0 2px 72px;
    border: 0;
    font-size: 12px;
    line-height: 1.42;
    color: #322b22;
    overflow-wrap: anywhere;
    vertical-align: top;
  }
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table td::before {
    content: attr(data-label);
    position: absolute;
    left: 0;
    top: 2px;
    width: 64px;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.55;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #7a6a50;
  }
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table td.plan-num {
    display: inline-flex;
    align-items: center;
    width: auto;
    min-height: 24px;
    padding: 1px 8px;
    margin: 0 0 5px;
    border: 1px solid #d3bd90;
    border-radius: 99px;
    background: #f4ead4;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    line-height: 1.3;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: #6f531b;
    text-align: left;
  }
  .playbook-page .plan-page-sheet .pb-overview .plan-overview-table td.plan-num::before {
    content: attr(data-label);
    position: static;
    width: auto;
    margin-right: 4px;
    font: inherit;
    letter-spacing: inherit;
    line-height: inherit;
    color: inherit;
  }
}
`,ri=`/* ==========================================================================
   Plan / Playbook parchment sheet — paper document, compact source rows, print
   (Legacy Plan toolbar/share/toast chrome removed in v4.0.0.)
   ========================================================================== */
.plan-doc {
  /* Light “paper” theme scoped to the printable sheet. Overrides shared tokens
     so shared components (ClassBadge, ClaimCard, ConfidenceBadge…) read on paper. */
  --paper: #f3eee3;
  --paper-2: #fbf8f1;
  --paper-3: #ece4d4;
  --paper-line: #d6cbb7;
  --paper-line-strong: #c2b497;
  --bg-elevated: #ece4d4;
  --panel: #fbf8f1;
  --panel-2: #ece4d4;
  --panel-3: #e5dbc8;
  --ink: #1f1b17;
  --ink-soft: #3a3227;
  --muted: #5c4d36;
  --faint: #73644d;
  --border: #d6cbb7;
  --border-strong: #c2b497;
  --gold: #7d5e22;
  --gold-bright: #7a4f14;
  --gold-dim: #efe3c9;
  --success: #2f6b3f;
  --warning: #8a5a14;
  --danger: #8a2d20;
  --info: #235a7a;
  --violet: #533b7a;
  --class-chaos: #a8402b;
  --class-death: #6b4fb3;
  --class-life: #7a5c10;
  --class-nature: #3d6a33;
  --class-sorcery: #2a7290;

  color: var(--ink);
  background-color: var(--paper);
  background-image:
    radial-gradient(120% 90% at 12% 0%, rgba(170, 130, 70, 0.1), transparent 55%),
    radial-gradient(100% 80% at 92% 100%, rgba(150, 110, 60, 0.09), transparent 60%),
    repeating-linear-gradient(0deg, rgba(120, 90, 40, 0.018) 0 1px, transparent 1px 4px);
  border: 1px solid #ddd3c1;
  border-radius: 6px;
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.55), 0 2px 0 rgba(255, 255, 255, 0.5) inset;
  padding: 44px 48px 36px;
  font-family: var(--font-sans);
  font-size: 13.5px;
  line-height: 1.6;
  overflow-wrap: break-word;
  min-width: 0;
}
.plan-doc h1, .plan-doc h2, .plan-doc h3, .plan-doc h4 {
  color: #17130f;
  font-family: var(--font-display);
  font-weight: 600;
  letter-spacing: -0.005em;
}
.plan-doc a { color: #7a4f14; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 2px; }
.plan-doc a:hover { color: #5d3a0c; }
.plan-doc code {
  font-family: var(--font-mono); font-size: 0.9em;
  background: #e9e0cf; border-radius: 4px; padding: 1px 4px; color: #4a3d2a;
}

/* Sprites + class marks on paper */
.plan-doc .sprite {
  background: radial-gradient(circle at 30% 20%, color-mix(in srgb, var(--sprite-class) 20%, transparent), transparent 62%), #ece4d4;
  border-color: #c9bda7;
}
.plan-doc .sprite img { filter: none; }
.plan-doc .sprite-fallback { color: color-mix(in srgb, var(--sprite-class) 82%, #1f1b17 18%); }
.plan-doc .class-badge { font-size: 11.5px; }

/* Shared tag overrides on paper */
.plan-doc .mini-tag { background: #e9e0cf; color: #5f5038; }
.plan-doc .mini-gold, .plan-doc .mini-warning { background: #f0e2c4; color: #6d4b10; }
.plan-doc .mini-red, .plan-doc .mini-danger, .plan-doc .mini-error { background: #f6dfdb; color: #8a2d20; }
.plan-doc .mini-green, .plan-doc .mini-success { background: #e1efdf; color: #2f6236; }
.plan-doc .mini-blue, .plan-doc .mini-info { background: #e0edf4; color: #235a74; }
.plan-doc .mini-violet { background: #ece5f6; color: #533b7a; }
.plan-doc .pill { background: #ece4d4; border-color: #cfc0a5; color: #4d4130; }
.plan-doc .pill-gold { background: #f0e2c4; border-color: #d3b67c; color: #6d4b10; }
.plan-doc .pill-red { background: #f6dfdb; border-color: #dfb0a7; color: #8a2d20; }
.plan-doc .pill-green { background: #e1efdf; border-color: #b6d5b1; color: #2f6236; }
.plan-doc .pill-blue { background: #e0edf4; border-color: #b3d0e0; color: #235a74; }
.plan-doc .pill-violet { background: #ece5f6; border-color: #cab9e1; color: #533b7a; }

/* Sheet header ------------------------------------------------------------- */
.plan-head {
  display: flex; flex-direction: column; gap: 11px;
  border-bottom: 2px solid #2f2a22;
  padding-bottom: 18px; margin-bottom: 20px;
}
.plan-head-top { display: flex; align-items: center; justify-content: space-between; gap: 6px 16px; flex-wrap: wrap; }
.plan-doc-eyebrow {
  font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.18em;
  text-transform: uppercase; color: #7d5e22; font-weight: 700;
}
.plan-title {
  font-family: var(--font-display); font-weight: 500;
  font-size: clamp(30px, 4.4vw, 42px); line-height: 1.06; letter-spacing: -0.02em;
  color: #17130f; margin: 0;
}
.plan-head-badges { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.plan-spec-pill {
  display: inline-flex; align-items: center; gap: 7px; padding: 3px 11px 3px 3px;
  border-radius: 99px; background: #efe3c9; border: 1px solid #d3bd90; color: #4f3a12;
  font-size: 12px; font-weight: 700; line-height: 1.3;
}
.plan-spec-pill-abbr {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 26px; height: 22px; padding: 0 5px; border-radius: 99px;
  background: #7a4f14; color: #fbf6ea; font-family: var(--font-mono);
  font-size: 11px; letter-spacing: 0.04em;
}
.plan-spec-pill em {
  font-style: normal; font-family: var(--font-mono); font-size: 11px;
  text-transform: uppercase; letter-spacing: 0.06em; color: #7a4f14; opacity: 0.85;
}
.plan-pill-muted {
  display: inline-flex; align-items: center; padding: 3px 10px; border-radius: 99px;
  border: 1px solid var(--paper-line-strong); background: rgba(255, 255, 255, 0.35);
  color: #5f5038; font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.02em; white-space: nowrap;
}
.plan-pill-muted.is-bad { border-color: #d9a39b; background: #f6dfdb; color: #8a2d20; }

.plan-legality {
  border-radius: 8px; border: 1px solid #c9bda7; background: #fbf8f1;
  padding: 11px 13px; display: flex; flex-direction: column; gap: 7px;
}
.plan-legality.is-ok { border-color: #b3d0b4; background: #eef6ec; }
.plan-legality.is-warn { border-color: #ddc08a; background: #fbf3e2; }
.plan-legality.is-error { border-color: #d8a69e; background: #fbece9; }
.plan-legality-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; }
.plan-legality.is-ok .plan-legality-head { color: #2c6237; }
.plan-legality.is-warn .plan-legality-head { color: #7d5311; }
.plan-legality.is-error .plan-legality-head { color: #8a2d20; }
.plan-legality-head svg { flex: none; }
.plan-legality-info { font-family: var(--font-mono); font-size: 11px; color: #6d5d44; margin-left: 2px; }
.plan-legality-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.plan-issue { display: flex; align-items: flex-start; gap: 6px; font-size: 12.5px; line-height: 1.45; color: #3a3227; }
.plan-issue svg { flex: none; margin-top: 2px; }
.plan-issue.is-error { color: #8a2d20; }
.plan-issue.is-warning { color: #7d5311; }
.plan-issue.is-info { color: #235a74; }
.plan-disclaimer { font-size: 12px; color: #6d5d44; font-style: italic; margin: 0; }
.plan-origin { font-size: 11.5px; color: #6d5d44; line-height: 1.5; margin: 6px 0 0; }
.plan-origin strong { color: #42382a; }
.plan-origin a { color: #7a4d12; font-weight: 600; text-decoration: underline; text-underline-offset: 2px; }
.plan-label {
  font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.12em;
  text-transform: uppercase; color: #7d5e22; font-weight: 700;
}

/* Sections ----------------------------------------------------------------- */
.plan-section { margin-top: 28px; padding-top: 2px; }
.plan-section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.plan-kicker {
  font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.16em;
  text-transform: uppercase; color: #7d5e22; font-weight: 700; margin-bottom: 3px;
}
.plan-section-head h2 {
  font-family: var(--font-display); font-size: 26px; font-weight: 600; letter-spacing: -0.01em;
  line-height: 1.1; padding-bottom: 5px; border-bottom: 1.5px solid #2f2a22; color: #17130f; margin: 0;
}
.plan-section-sub { color: #6d5d44; font-size: 12.5px; line-height: 1.5; margin-top: 6px; max-width: 82ch; }
.plan-none { color: #6d5d44; font-size: 13px; font-style: italic; margin: 0; }
.plan-muted-line { color: #6d5d44; font-size: 12.5px; margin: 0; }
.plan-muted-inline { color: #5c4d36; font-size: 12px; }

/* Party slot cards --------------------------------------------------------- */
.plan-slots { display: flex; flex-direction: column; gap: 14px; }
.plan-slot {
  border: 1px solid var(--paper-line); border-radius: 8px; background: var(--paper-2);
  padding: 16px 16px 14px; display: flex; flex-direction: column; gap: 11px;
  box-shadow: 0 1px 0 rgba(255, 255, 255, 0.55) inset; min-width: 0;
}
.plan-slot-head { display: flex; align-items: center; gap: 11px; flex-wrap: wrap; }
.plan-slot-no {
  flex: none; font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.1em;
  text-transform: uppercase; color: #6f531b; border: 1px solid #d3bd90; background: #f4ead4;
  border-radius: 99px; padding: 3px 8px; white-space: nowrap;
}
.plan-slot-id { min-width: 0; flex: 1 1 220px; }
.plan-slot-id h3 { font-family: var(--font-display); font-size: 21px; font-weight: 600; line-height: 1.15; color: #17130f; margin: 0 0 3px; }
.plan-slot-tags { display: flex; align-items: center; gap: 5px 7px; flex-wrap: wrap; font-size: 12px; color: #6d5d44; }

.plan-stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; margin: 0; }
.plan-stats > div {
  border: 1px solid var(--paper-line); border-radius: 6px; background: #f5f0e6;
  padding: 5px 7px; display: flex; flex-direction: column; gap: 1px; min-width: 0;
}
.plan-stats dt { font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: #5c4d36; }
.plan-stats dd { margin: 0; font-family: var(--font-mono); font-size: 14px; font-weight: 700; color: #2a241d; }
.plan-stats > div.is-total { background: #f1e6cf; border-color: #d3bd90; }
.plan-stats > div.is-total dd { color: #6d4b10; }

.plan-fusion { display: flex; flex-direction: column; gap: 4px; border-top: 1px dashed var(--paper-line); padding-top: 9px; }
.plan-fusion-body { display: flex; flex-direction: column; gap: 5px; }
.plan-fusion-main { font-size: 13px; }
.plan-fusion-trait { display: flex; align-items: flex-start; gap: 7px; flex-wrap: wrap; font-size: 12.5px; color: #3a3227; line-height: 1.5; }
.plan-traits { display: flex; flex-direction: column; gap: 6px; }
.plan-trait { border: 1px solid var(--paper-line); border-radius: 6px; background: #f8f4ec; padding: 7px 9px; }
.plan-trait.is-muted { opacity: 0.82; }
.plan-trait-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.plan-trait-tag {
  font-family: var(--font-mono); font-size: 11px; font-weight: 700; letter-spacing: 0.09em;
  text-transform: uppercase; color: #6d4b10; background: #f0e2c4; border: 1px solid #ddc896;
  border-radius: 4px; padding: 1px 5px; white-space: nowrap;
}
.plan-trait-name { font-size: 13px; font-weight: 700; color: #231e18; }
.plan-trait-text { font-size: 12.5px; line-height: 1.5; color: #4f4536; margin: 3px 0 0; }

/* Panels ------------------------------------------------------------------- */
.plan-panel {
  border: 1px solid var(--paper-line); border-radius: 8px; background: var(--paper-2);
  padding: 13px 14px 12px; display: flex; flex-direction: column; gap: 8px; min-width: 0;
}
.plan-section > .plan-panel { margin-top: 12px; }
.plan-panel-head { display: flex; align-items: baseline; justify-content: space-between; gap: 6px 12px; flex-wrap: wrap; }
.plan-panel-head h3 { font-family: var(--font-display); font-size: 19px; font-weight: 600; line-height: 1.2; color: #17130f; margin: 0; }
.plan-panel-head h4 { font-family: var(--font-display); font-size: 16.5px; font-weight: 600; line-height: 1.2; color: #231e18; margin: 0; }
.plan-panel-meta { font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.02em; color: #6d5d44; }
.plan-panel-meta.is-warn { color: #8a5a14; }
.plan-prose { font-size: 13px; line-height: 1.6; color: #3a3227; margin: 0; }
.plan-rule-note { font-size: 12px; line-height: 1.5; color: #6d5d44; margin: 0; }
.plan-rule-note strong { color: #3a3227; }
.plan-cost-line { font-size: 12.5px; color: #3a3227; margin: 0; }
.plan-cost-line strong { color: #4f3a12; }
.plan-error-line, .plan-warn-line { display: flex; align-items: flex-start; gap: 6px; font-size: 12.5px; line-height: 1.45; border-radius: 6px; padding: 6px 8px; margin: 0; }
.plan-error-line svg, .plan-warn-line svg { flex: none; margin-top: 1px; }
.plan-error-line { color: #8a2d20; background: #fbeae7; border: 1px solid #e0b6af; }
.plan-warn-line { color: #7d5311; background: #fbf3e2; border: 1px solid #e2c896; }

.plan-mat-list { display: flex; flex-direction: column; gap: 5px; }
.plan-mat {
  display: flex; align-items: flex-start; gap: 10px;
  border: 1px solid var(--paper-line); border-radius: 6px; background: #f8f4ec;
  padding: 6px 8px; font-size: 12.5px; line-height: 1.48; min-width: 0;
}
.plan-mat.is-empty { background: transparent; border-style: dashed; }
.plan-mat.is-locked .plan-mat-body { opacity: 0.92; }
.plan-mat-slot {
  flex: 0 0 112px; font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.02em;
  color: #6d5d44; line-height: 1.5; padding-top: 1px;
}
.plan-mat-slot em { display: block; font-style: normal; font-size: 11px; color: #5c4d36; text-transform: uppercase; letter-spacing: 0.04em; }
.plan-mat-body { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
.plan-mat-main { color: #231e18; min-width: 0; }
.plan-mat-main strong { color: #1a1612; }
.plan-mat-text { margin: 0; color: #4f4536; font-size: 12px; line-height: 1.48; }

.plan-kv-list { margin: 0; display: flex; flex-direction: column; gap: 3px; }
.plan-kv-list > div { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; line-height: 1.5; }
.plan-kv-list dt {
  flex: 0 0 152px; font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.04em;
  text-transform: uppercase; color: #5c4d36; padding-top: 2px;
}
.plan-kv-list dd { margin: 0; flex: 1; min-width: 0; color: #3a3227; }

.plan-table-wrap { overflow-x: auto; border: 1px solid var(--paper-line); border-radius: 6px; }
.plan-table { width: 100%; border-collapse: collapse; font-size: 12.5px; line-height: 1.5; }
.plan-table th {
  text-align: left; font-family: var(--font-mono); font-size: 11px; font-weight: 700;
  letter-spacing: 0.08em; text-transform: uppercase; color: #6d5d44;
  background: #ece4d4; padding: 6px 8px; border-bottom: 1px solid var(--paper-line); white-space: nowrap;
}
.plan-table td { padding: 6px 8px; border-bottom: 1px solid #e6ddcc; vertical-align: top; color: #3a3227; }
.plan-table tr:last-child td { border-bottom: 0; }
.plan-table td strong { color: #1f1b17; }
.plan-num { font-family: var(--font-mono); font-size: 11.5px; white-space: nowrap; }

.plan-slot-notes {
  margin: 0; font-size: 12.5px; line-height: 1.55; color: #3a3227;
  border-left: 3px solid #c9aa70; padding: 2px 0 2px 9px; white-space: pre-wrap;
}

/* Team & rules blocks ------------------------------------------------------ */
.plan-tag-row { display: flex; align-items: center; gap: 5px 6px; flex-wrap: wrap; }
.plan-inline-badge {
  font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.03em; color: #4f3a12;
  background: #f0e2c4; border: 1px solid #ddc896; border-radius: 99px; padding: 2px 8px; white-space: nowrap;
}
.plan-trait-tags { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.plan-count-pill {
  font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.02em; color: #4f3a12;
  background: #f0e2c4; border: 1px solid #ddc896; border-radius: 99px; padding: 2px 9px; white-space: nowrap;
}
.plan-count-pill.is-bad { color: #8a2d20; background: #f6dfdb; border-color: #dfb0a7; }

.plan-anoint-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.plan-anoint { border: 1px solid var(--paper-line); border-radius: 6px; background: #f8f4ec; padding: 7px 9px; }
.plan-anoint.is-bad { border-color: #dfb0a7; background: #fbece9; }
.plan-anoint-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.plan-anoint-head strong { font-size: 13px; color: #1a1612; }
.plan-home-spec {
  font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase;
  color: #533b7a; background: #ece5f6; border: 1px solid #cab9e1; border-radius: 99px; padding: 1px 6px;
}
.plan-anoint-text { margin: 3px 0 0; font-size: 12.5px; line-height: 1.5; color: #4f4536; }

.plan-relic-list { display: flex; flex-direction: column; gap: 8px; }
.plan-relic {
  border: 1px solid var(--paper-line); border-radius: 6px; background: #f8f4ec;
  padding: 9px 10px; display: flex; flex-direction: column; gap: 5px; min-width: 0;
}
.plan-relic-head { display: flex; align-items: baseline; gap: 6px 8px; flex-wrap: wrap; }
.plan-relic-name { font-family: var(--font-display); font-size: 16.5px; font-weight: 600; color: #17130f; }
.plan-relic-title { font-size: 11.5px; color: #6d5d44; }
.plan-relic-meta { display: flex; flex-wrap: wrap; gap: 3px 14px; font-size: 12px; color: #3a3227; }
.plan-relic-meta em, .plan-guild-meta em, .plan-guild-bonuses em, .plan-guild-unlock em {
  font-style: normal; font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.06em;
  text-transform: uppercase; color: #7a6a50; margin-right: 4px;
}
.plan-relic-meta strong { color: #4f3a12; }
.plan-effect-list { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
.plan-effect-list li { display: flex; align-items: flex-start; gap: 7px; flex-wrap: wrap; font-size: 12px; line-height: 1.48; color: #4f4536; }
.plan-effect-list li.is-newest { color: #1f1b17; font-weight: 600; }
.plan-rank-badge {
  flex: none; font-family: var(--font-mono); font-size: 11px; font-weight: 700; color: #6d4b10;
  background: #f0e2c4; border: 1px solid #ddc896; border-radius: 4px; padding: 1px 5px; white-space: nowrap;
}

.plan-cardset-list { display: flex; flex-direction: column; gap: 8px; }
.plan-cardset {
  border: 1px solid var(--paper-line); border-radius: 6px; background: #f8f4ec;
  padding: 9px 10px; display: flex; flex-direction: column; gap: 6px; min-width: 0;
}
.plan-cardset-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.plan-cardset-head strong { font-family: var(--font-display); font-size: 16px; font-weight: 600; color: #17130f; }
.plan-tier-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.plan-tier-list li {
  display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap;
  padding: 5px 7px; border-radius: 5px; border: 1px solid #e3d9c6;
  background: rgba(255, 255, 255, 0.3); font-size: 12px; line-height: 1.48; color: #6d5d44;
}
.plan-tier-list li.is-reached { border-color: #c3d9c0; background: #eef5ec; color: #35573b; }
.plan-tier-list li.is-target { border-color: #d3bd90; background: #f6ecd6; color: #3a3227; }
.plan-tier-name { flex: 0 0 122px; font-family: var(--font-mono); font-size: 11px; font-weight: 700; color: #3a3227; }
.plan-tier-name em { font-style: normal; font-weight: 500; color: #7a6a50; }
.plan-tier-text { flex: 1 1 180px; min-width: 0; }

.plan-guild-list { display: flex; flex-direction: column; gap: 7px; }
.plan-guild {
  border: 1px solid var(--paper-line); border-radius: 6px; background: #f8f4ec;
  padding: 8px 10px; display: flex; flex-direction: column; gap: 3px; min-width: 0;
}
.plan-guild-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.plan-guild-head strong { font-family: var(--font-display); font-size: 16px; font-weight: 600; color: #17130f; }
.plan-guild-meta, .plan-guild-bonuses, .plan-guild-unlock { margin: 0; font-size: 12px; line-height: 1.5; color: #4f4536; }

/* Sources ------------------------------------------------------------------ */
.plan-sources { margin-top: 30px; }
.plan-source-group { margin-top: 14px; }
.plan-source-group-title {
  font-family: var(--font-display); font-size: 18px; font-weight: 600; color: #17130f;
  padding-bottom: 4px; border-bottom: 1px solid var(--paper-line); margin: 0 0 8px;
}
.plan-source-item { margin-top: 9px; }
.plan-source-item-title {
  font-family: var(--font-sans); font-size: 12.5px; font-weight: 700; color: #2a241d;
  margin: 0 0 4px; letter-spacing: 0.005em;
}

/* Claim cards restyled for the light paper (base.css is dark by default) */
.plan-doc .claim {
  background: #fbf8f1; border-color: #d6cbb7; border-radius: 6px;
  padding: 8px 10px 7px;
}
.plan-doc .claim::before { top: 8px; bottom: 8px; background: #c2b497; }
.plan-doc .claim-verified::before { background: #3f7f52; }
.plan-doc .claim-official::before { background: #3c7396; }
.plan-doc .claim-community::before { background: #b07a26; }
.plan-doc .claim-unknown::before { background: #9a8b72; }
.plan-doc .claim-kind { color: #6d5d44; }
.plan-doc .claim-label { color: #1f1b17; font-size: 12.5px; }
.plan-doc .claim-detail { color: #4f4536; font-size: 12px; }
.plan-doc .claim-detail.is-clamped { display: block; -webkit-line-clamp: unset; overflow: visible; }
.plan-doc .claim-meta { gap: 3px; }
.plan-doc .claim-meta dt { color: #7a6a50; min-width: 58px; }
.plan-doc .claim-meta dd { color: #3a3227; }
.plan-doc .claim-foot { margin-top: 6px; }
.plan-doc .evidence-link { color: #7a4f14; text-decoration: underline; text-underline-offset: 2px; }
.plan-doc .evidence-name { color: #6d5d44; }
.plan-doc .source-empty {
  color: #6d5d44; border-color: #c9bda7; background: #fbf8f1;
  border-radius: 6px; padding: 8px 10px; font-size: 12px;
}
.plan-doc .source-list { gap: 7px; }
.plan-doc .conf-badge { font-size: 11px; padding: 1px 6px; }
.plan-doc .conf-verified { color: #2c6237; background: #e3f0e2; border-color: #b3d0b4; }
.plan-doc .conf-official { color: #235a74; background: #e0edf4; border-color: #b3d0e0; }
.plan-doc .conf-community { color: #7a5415; background: #f5ebd5; border-color: #ddc896; }
.plan-doc .conf-unknown { color: #5c5663; background: #ece8e2; border-color: #cfc7bb; }
.plan-doc .conf-badge .conf-mark { width: 5px; height: 5px; }

/* Responsive --------------------------------------------------------------- */
@media (max-width: 760px) {
  .plan-sheet-wrap { margin-top: 12px; padding: 0 10px; }
  .plan-doc { padding: 22px 15px 20px; border-radius: 4px; font-size: 13px; }
  .plan-title { font-size: 29px; }
  .plan-head { padding-bottom: 14px; margin-bottom: 16px; }
  .plan-section { margin-top: 22px; }
  .plan-section-head h2 { font-size: 23px; }
  .plan-slot { padding: 12px 11px 11px; }
  .plan-panel { padding: 11px 10px 10px; }
  .plan-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .plan-mat { flex-direction: column; gap: 3px; }
  .plan-mat-slot { flex: none; }
  .plan-mat-slot em { display: inline; margin-left: 5px; }
  .plan-kv-list dt { flex-basis: 112px; }
  .plan-tier-name { flex-basis: 100%; }
  .plan-guild, .plan-relic, .plan-cardset { padding: 8px; }
  .plan-table th, .plan-table td { padding: 5px 6px; }
}

/* Print -------------------------------------------------------------------- */
@media print {
  @page { margin: 14mm; }

  html, body { background: #fff !important; }
  body::before { display: none !important; }

  .topbar, .mobile-nav, .site-footer, .modal-layer, .modal-card {
    display: none !important;
  }
  .app-main, .plan-sheet-wrap {
    display: block !important;
    background: #fff !important;
    padding: 0 !important;
    margin: 0 !important;
    max-width: none !important;
    width: auto !important;
    min-height: 0 !important;
  }
  .plan-doc {
    --paper: #fff;
    --paper-2: #fff;
    --paper-3: #fff;
    --paper-line: #c7bfb0;
    --paper-line-strong: #aaa08e;
    --border: #c7bfb0;
    --border-strong: #aaa08e;
    --bg-elevated: #fff;
    --panel: #fff;
    --panel-2: #fff;
    --panel-3: #fff;
    background: #fff !important;
    background-image: none !important;
    color: #111 !important;
    box-shadow: none !important;
    border: 0 !important;
    border-radius: 0 !important;
    padding: 0 !important;
    margin: 0 !important;
    max-width: none !important;
    font-size: 10.5pt;
    line-height: 1.5;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .plan-doc .plan-panel, .plan-doc .plan-slot, .plan-doc .plan-trait, .plan-doc .plan-mat,
  .plan-doc .plan-anoint, .plan-doc .plan-relic, .plan-doc .plan-cardset, .plan-doc .plan-guild,
  .plan-doc .claim, .plan-doc .source-empty {
    box-shadow: none !important;
    background: #fff !important;
  }
  .plan-doc .plan-mat.is-empty { background: transparent !important; }
  .plan-doc .plan-table th { background: #f0f0f0 !important; }
  .plan-doc .plan-table thead { display: table-header-group; }
  .plan-doc .plan-table tr { break-inside: avoid; page-break-inside: avoid; }
  .plan-doc a, .plan-doc .evidence-link {
    color: #111 !important;
    text-decoration: none !important;
  }
  .plan-doc .plan-none, .plan-doc .plan-muted-line, .plan-doc .plan-rule-note,
  .plan-doc .plan-section-sub, .plan-doc .plan-muted-inline {
    color: #333 !important;
  }
  .plan-doc .plan-head { break-after: avoid; page-break-after: avoid; }
  .plan-doc .plan-slot, .plan-doc .plan-panel, .plan-doc .claim, .plan-doc .plan-source-item,
  .plan-doc .plan-trait, .plan-doc .plan-mat, .plan-doc .plan-anoint, .plan-doc .plan-relic,
  .plan-doc .plan-cardset, .plan-doc .plan-guild, .plan-doc .plan-legality, .plan-doc .plan-stats {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .plan-doc .plan-section-head, .plan-doc .plan-panel-head, .plan-doc .plan-slot-head,
  .plan-doc .plan-source-group-title, .plan-doc .plan-source-item-title,
  .plan-doc h2, .plan-doc h3, .plan-doc h4 {
    break-after: avoid;
    page-break-after: avoid;
  }
  .plan-table-wrap { overflow: visible !important; }
  .plan-doc .plan-sources { break-before: auto; }
}

/* ==========================================================================
   A4 plan sheet pages
   ========================================================================== */
.plan-sheet-wrap { max-width: 230mm; margin: 16px auto 0; padding: 0 10px; }
.plan-doc.plan-page-sheet {
  width: 210mm;
  min-height: 297mm;
  margin: 0 auto 16px;
  padding: 9mm 9mm 8mm;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  border-radius: 3px;
  box-shadow: 0 10px 34px rgba(0, 0, 0, 0.42);
  font-size: 11.5px;
  line-height: 1.42;
}
.plan-page-body { flex: 1 1 auto; min-width: 0; }
.plan-page-foot {
  margin-top: 7px;
  padding-top: 5px;
  border-top: 1.5px solid #2f2a22;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 10px;
  align-items: baseline;
  font-size: 11px;
  line-height: 1.35;
  color: #6d5d44;
}
.plan-page-foot-label { font-weight: 700; color: #42382a; white-space: nowrap; }
.plan-page-foot-meta { text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.plan-page-foot-num { font-weight: 700; color: #2f2a22; white-space: nowrap; font-family: var(--font-mono); }
.plan-page-sheet .plan-head { margin-bottom: 8px; padding-bottom: 8px; border-bottom-width: 1px; }
.plan-page-sheet .plan-title { font-size: 27px; line-height: 1.12; margin: 3px 0 6px; }
.plan-page-sheet .plan-head-top { margin-bottom: 2px; }
.plan-page-sheet .plan-doc-eyebrow, .plan-page-sheet .plan-kicker { font-size: 11px; letter-spacing: 0.1em; }
.plan-page-sheet .plan-head-badges { gap: 4px; margin-bottom: 6px; }
.plan-page-sheet .plan-spec-pill { font-size: 11px; padding: 2px 8px 2px 3px; }
.plan-page-sheet .plan-pill-muted { font-size: 11px; padding: 2px 6px; }
.plan-page-sheet .plan-legality { padding: 6px 8px; margin: 5px 0 6px; gap: 3px; }
.plan-page-sheet .plan-legality-head { font-size: 12px; }
.plan-page-sheet .plan-legality-list { gap: 2px 8px; margin-top: 3px; }
.plan-page-sheet .plan-issue { font-size: 11px; line-height: 1.32; }
.plan-page-sheet .plan-disclaimer { font-size: 11px; margin: 4px 0 5px; }
.plan-page-sheet .plan-origin { font-size: 11px; margin: 4px 0 0; line-height: 1.4; }
.plan-page-sheet .plan-label { font-size: 11px; }
.plan-page-sheet .plan-section { margin-top: 9px; }
.plan-page-sheet .plan-section-head { margin-bottom: 6px; padding-bottom: 4px; }
.plan-page-sheet .plan-section-head h2 { font-size: 18px; margin: 1px 0 2px; }
.plan-page-sheet .plan-section-sub { font-size: 11px; line-height: 1.4; margin: 0; }
.plan-page-sheet .plan-slots { gap: 7px; }
.plan-page-sheet .plan-slot { padding: 8px 9px 9px; gap: 6px; border-radius: 4px; break-inside: avoid; }
.plan-page-sheet .plan-slot-head { gap: 6px; padding-bottom: 5px; }
.plan-page-sheet .plan-slot-no { font-size: 11px; padding: 2px 5px; }
.plan-page-sheet .plan-slot-id h3 { font-size: 17px; }
.plan-page-sheet .plan-slot-tags { gap: 3px; margin-top: 2px; }
.plan-page-sheet .plan-stats { gap: 3px; grid-template-columns: repeat(6, minmax(0, 1fr)); }
.plan-page-sheet .plan-fusion { padding: 5px 7px; }
.plan-page-sheet .plan-traits { gap: 5px; }
.plan-page-sheet .plan-trait { padding: 4px 6px; }
.plan-page-sheet .plan-trait-text { font-size: 11px; line-height: 1.35; margin: 1px 0 0; }
.plan-page-sheet .plan-panel { padding: 6px 8px 7px; gap: 4px; margin-top: 4px; }
.plan-page-sheet .plan-panel-head h3 { font-size: 11.5px; }
.plan-page-sheet .plan-panel-meta, .plan-page-sheet .plan-prose, .plan-page-sheet .plan-rule-note { font-size: 11px; line-height: 1.35; }
.plan-page-sheet .plan-mat-list { gap: 3px; }
.plan-page-sheet .plan-mat { padding: 3px 5px; }
.plan-page-sheet .plan-mat-slot { font-size: 11px; padding: 1px 4px; }
.plan-page-sheet .plan-mat-main { font-size: 11px; }
.plan-page-sheet .plan-mat-main strong { font-size: 11px; }
.plan-page-sheet .plan-mat-text { font-size: 11px; line-height: 1.3; margin: 1px 0 0; }
.plan-page-sheet .plan-cost-line { font-size: 11px; }
.plan-page-sheet .plan-gem-table { font-size: 11px; }
.plan-page-sheet .plan-gem-table th, .plan-page-sheet .plan-gem-table td { padding: 3px 5px; line-height: 1.3; }
.plan-page-sheet .plan-gem-table .claim, .plan-page-sheet .plan-gem-table .claim-card { padding: 2px 4px; font-size: 11px; }
.plan-page-sheet .plan-kv-list { font-size: 11px; gap: 2px 8px; }
.plan-page-sheet table.plan-table th, .plan-page-sheet table.plan-table td { padding: 3px 5px; }
.plan-page-sheet .plan-panel table, .plan-page-sheet .plan-perk-table { font-size: 11px; }

/* Summary overview */
.plan-overview-table { width: 100%; border-collapse: collapse; font-size: 11px; line-height: 1.32; margin-top: 2px; }
.plan-overview-table th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #6d5d44; border-bottom: 1.5px solid #2f2a22; padding: 3px 5px; }
.plan-overview-table td { padding: 3px 5px; border-bottom: 1px solid #d6cbb7; vertical-align: top; }
.plan-overview-table td.plan-num { font-family: var(--font-mono); width: 26px; text-align: right; color: #6d5d44; }
.plan-overview-team { margin-top: 7px; display: flex; flex-direction: column; gap: 2px; font-size: 11px; line-height: 1.38; }
.plan-overview-team strong { display: inline-block; min-width: 82px; color: #42382a; }

/* Compact sources pages */
.plan-source-group { margin-top: 2px; }
.plan-source-item.is-compact { margin: 0 0 5px; padding: 0 0 4px; border-bottom: 1px solid #e0d6c4; break-inside: avoid; }
.plan-source-item.is-compact:last-child { border-bottom: 0; }
.plan-source-item.is-compact h4 { font-size: 11px; margin: 0 0 1px; color: #1f1b17; }
.plan-compact-claims { margin: 0; padding: 0 0 0 13px; display: flex; flex-direction: column; gap: 1px; font-size: 11px; line-height: 1.34; color: #3a3227; }
.plan-compact-claims li::marker { color: #7a5c10; }
.plan-compact-claims li.is-unknown { color: #6d5d44; }
.plan-compact-ev { color: #73644d; font-family: var(--font-mono); font-size: 11px; }

@media (max-width: 820px) {
  .plan-sheet-wrap { max-width: none; padding: 0 8px; }
  .plan-doc.plan-page-sheet {
    width: 100% !important; max-width: 100%; min-height: 0; height: auto;
    padding: 16px 13px 14px; font-size: 12px; border-radius: 4px;
  }
  .plan-page-sheet .plan-overview-table { display: block; overflow-x: auto; }
  .plan-page-sheet .plan-panel { overflow-x: auto; }
  .plan-page-foot { grid-template-columns: minmax(0, 1fr) auto; }
  .plan-page-foot-meta { display: none; }
}

@media print {
  @page { size: A4; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  .plan-sheet-wrap { width: auto !important; max-width: none !important; margin: 0 !important; padding: 0 !important; display: block !important; }
  .plan-doc.plan-page-sheet {
    width: 210mm !important; height: 297mm !important; min-height: 0 !important; max-height: 297mm;
    margin: 0 !important; padding: 9mm 9mm 8mm !important;
    border: 0 !important; border-radius: 0 !important; box-shadow: none !important;
    overflow: hidden;
    break-after: page; page-break-after: always; break-inside: avoid; page-break-inside: avoid;
    font-size: 10pt; line-height: 1.38;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .plan-doc.plan-page-sheet:last-of-type { break-after: auto; page-break-after: auto; }
  .plan-page-foot { margin-top: auto; }
  .plan-doc a { color: #7a4d12 !important; text-decoration: none !important; }
}
`,Rn="atlas.playbook.snapshot.v1.";function Pa(a){return JSON.parse(JSON.stringify(a))}function di(a){try{const o=window.sessionStorage.getItem(`${Rn}${a}`);if(!o)return null;const i=JSON.parse(o);return!i||typeof i!="object"||!i.meta||!i.build||!i.config||i.meta.buildId!==a?null:i}catch{return null}}function ci(a,o){try{o?window.sessionStorage.setItem(`${Rn}${a}`,JSON.stringify(o)):window.sessionStorage.removeItem(`${Rn}${a}`)}catch{}}function Bn(a){const[o,i]=u.useState(()=>typeof window<"u"&&typeof window.matchMedia=="function"?window.matchMedia(a).matches:!1);return u.useEffect(()=>{if(typeof window>"u"||typeof window.matchMedia!="function")return;const t=window.matchMedia(a),n=()=>i(t.matches);if(n(),typeof t.addEventListener=="function")return t.addEventListener("change",n),()=>t.removeEventListener("change",n)},[a]),o}function Ta(){return new Promise(a=>{if(typeof window>"u"||typeof window.requestAnimationFrame!="function"){a();return}window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>a()))})}function mi(a,o,i){if(a.length===0)return[];if(i<=1)return a.map(()=>i===1?1:null);const t=Array.from({length:i},()=>0);for(const w of o){if(w.side!=="enemy")continue;const j=w;let r=typeof j.wave=="number"&&Number.isFinite(j.wave)?j.wave:null;if(r==null&&j.uid){const m=/^enemy:w(\d+):/.exec(j.uid);m&&(r=Number(m[1]))}const h=r??0;h>=0&&h<t.length&&(t[h]+=Math.max(0,w.maxHp))}const n=t.reduce((w,j)=>w+j,0);if(n<=0||t.some(w=>w<=0))return a.map(()=>null);const l=[];let c=0;for(const w of t)c+=w,l.push(c);const I=n*.0015;let x=0;return a.map((w,j)=>{const h=(1-Math.max(0,Math.min(100,w.enemyHpRemainingPct))/100)*n;let m=1;for(;m<i&&h>l[m-1]+I;)m+=1;return m<i&&h<=l[m-1]+I&&x>=l[m-1]-I&&j>0&&(m+=1),x=h,m})}async function hi(a){try{if(navigator.clipboard&&typeof navigator.clipboard.writeText=="function")return await navigator.clipboard.writeText(a),!0}catch{}try{const o=document.createElement("textarea");o.value=a,o.style.position="fixed",o.style.top="-1000px",o.style.opacity="0",document.body.appendChild(o),o.select();const i=document.execCommand("copy");return o.remove(),i}catch{return!1}}function bi(a){const o=new Map;for(const i of a){const t=i.message.match(/^Slot (\d+):\s*(.*)$/),n=`${i.severity}|${t?t[2]:i.message}`,l=o.get(n)??{severity:i.severity,base:t?t[2]:i.message,slots:[],message:i.message};t&&!l.slots.includes(Number(t[1]))&&l.slots.push(Number(t[1])),o.set(n,l)}return[...o.values()].map(i=>{if(i.slots.length<=1)return{key:`${i.severity}|${i.message}`,severity:i.severity,text:i.message};const t=[...i.slots].sort((c,I)=>c-I),n=t[t.length-1]-t[0]===t.length-1,l=t.length>2&&n?`Slots ${t[0]}–${t[t.length-1]}`:`Slots ${t.join(", ")}`;return{key:`${i.severity}|${i.base}`,severity:i.severity,text:`${l}: ${i.base}`}})}function ke(a,o=110){const i=(a??"").replace(/\s+/g," ").trim().length;return i===0?0:Math.max(1,Math.ceil(i/Math.max(20,o)))}function En(a){var Y,L,K,F,ce;const{build:o,config:i,data:t,index:n,guide:l,keyIndex:c,sources:I,issues:x,groupedIssues:w,simResult:j,simOptions:r,simResolved:h,simSummary:m,shared:O,progress:xe,progressSummary:U,snapshotMeta:B,generatedAt:ee}=a,Q=[],he=new Map,_=new Set(i.sections),de=l.origin,le=o.party.map((d,v)=>({slot:d,i:v})).filter(({slot:d})=>!ka(d)),ge=o.party.map((d,v)=>({slot:d,i:v})).filter(({slot:d})=>ka(d)).map(({i:d})=>`Slot ${d+1}`),pe=o.specializationId?n.specById.get(o.specializationId)??null:null,ae=_.has("summary"),A=_.has("overview"),X=Da(o.notes),je=Fa(de),H=ss(je,3),ne=d=>(Q.push(d),d),S=(d,v,f)=>{d.input.blocks.push(v),he.set(v.id,f)};if(ae||A){const v=ne({input:{sectionId:"cover",tocLabel:ae&&A?"Summary & overview":ae?"Summary & legality":"Party & overview",kind:ae?"summary":"overview",blocks:[]},kind:ae?"summary":"overview",extraClass:A?"plan-sheet-overview":void 0});if(S(v,{kind:"atomic",id:"cover-head",units:8.2},()=>{var y;const k=O.record,g=typeof((y=k==null?void 0:k.extras)==null?void 0:y.creatureCount)=="number"?Math.max(0,Math.min(6,k.extras.creatureCount)):o.party.filter(E=>!!E.creatureId).length,P=O.isShared&&g<6;return e.jsxs("header",{className:"plan-head pb-cover-head",children:[e.jsx(js,{size:50,className:"pb-cover-seal is-ink",label:"Siralim Atlas playbook seal"}),e.jsxs("div",{className:"plan-head-top",children:[e.jsx("div",{className:"plan-doc-eyebrow",children:"Siralim Atlas — Playbook"}),e.jsxs("span",{className:"pb-updated-chip",children:["Updated ",Ga(o.updatedAt),e.jsxs("span",{className:"sr-only",children:[" (build updated ",Xe(o.updatedAt),")"]})]})]}),e.jsx("h1",{className:"plan-title",children:o.name||"Untitled build"}),e.jsxs("div",{className:"plan-head-badges",children:[pe?e.jsxs("span",{className:"plan-spec-pill",children:[e.jsx("span",{className:"plan-spec-pill-abbr","aria-hidden":"true",children:pe.abbreviation||pe.name.slice(0,2).toUpperCase()}),pe.name,pe.isChallenge&&e.jsx("em",{children:"Challenge"}),pe.isNew2_0&&e.jsx("em",{children:"New in 2.0"}),pe.starterAllowed&&e.jsx("em",{children:"Starter-eligible"})]}):o.specializationId?e.jsx("span",{className:"plan-pill-muted is-bad",children:"Unknown specialization"}):e.jsx("span",{className:"plan-pill-muted",children:"Any specialization"}),O.isShared&&e.jsxs(e.Fragment,{children:[O.isEdited?e.jsx("span",{className:"plan-pill-muted pb-edited-badge",children:O.badgeLabel}):e.jsxs(e.Fragment,{children:[e.jsxs("span",{className:"plan-pill-muted",children:["Shared build",de.stageLabel?` · ${de.stageLabel}`:""]}),O.approved&&e.jsxs("span",{className:"approved-badge",children:[e.jsx(gs,{size:11,"aria-hidden":"true"})," Approved build",e.jsx("span",{className:"sr-only",children:" — reviewed and approved by the site owner"})]})]}),P&&e.jsxs("span",{className:"plan-pill-muted pb-partial-badge",children:["Partial party · ",g,"/6 creatures"]})]}),!O.isShared&&e.jsx("span",{className:"plan-pill-muted",children:"Saved build"})]}),e.jsx("p",{className:"plan-disclaimer",children:"Legality is checked against the 2.0 snapshot rules and data; combat figures come from the deterministic Siralim Atlas simulator. Assumptions and coverage are listed in the Simulator & benchmarks section (enable it under Sheet options → Sections)."})]})}),ae){const k=is(x),g=k.error>0,P=k.warning>0,y=e.jsx(e.Fragment,{children:e.jsxs("div",{className:"plan-legality-head",children:[g?e.jsx(mn,{size:16,"aria-hidden":"true"}):P?e.jsx(An,{size:16,"aria-hidden":"true"}):e.jsx(On,{size:16,"aria-hidden":"true"}),e.jsx("strong",{children:g||P?`${k.error} error${k.error===1?"":"s"} · ${k.warning} warning${k.warning===1?"":"s"}`:"No legality issues"}),k.info>0&&e.jsxs("span",{className:"plan-legality-info",children:[k.info," note",k.info===1?"":"s"]})]})}),E=`plan-legality ${g?"is-error":P?"is-warn":"is-ok"}`;w.length===0?S(v,{kind:"atomic",id:"cover-legality",units:2.8},()=>e.jsx("div",{className:E,children:y})):S(v,{kind:"rows",id:"cover-legality",headerUnits:2.8,rowUnits:w.map(N=>1+ke(N.text,120)*.55)},N=>{const M=w.slice(N.rowStart??0,N.rowEnd??0);return e.jsxs("div",{className:E,children:[y,e.jsx("ul",{className:"plan-legality-list",children:M.map(b=>e.jsx("li",{className:`plan-issue is-${b.severity}`,children:e.jsx("span",{children:b.text})},b.key))})]})})}const f=l.totals;S(v,{kind:"atomic",id:"cover-strip",units:9.6},()=>{const k=[{key:"creatures",label:"Creatures",value:q(f.creatures)},{key:"fusions",label:"Fusions",value:q(f.fusions)},{key:"brimstone",label:"Brimstone",value:q(f.brimstone)},{key:"piety",label:"Piety",value:q(f.piety)},{key:"cards",label:"Cards",value:q(f.cards)},{key:"relics",label:"Relics",value:q(f.relics)},{key:"anointments",label:"Anointments",value:q(f.anointments)},{key:"guilds",label:"Guilds",value:q(f.guildTargets)}];return e.jsxs("section",{className:"pb-cover-strip","aria-label":"Party sprites and build totals",children:[e.jsx("div",{className:"pb-sprite-strip",children:o.party.map((g,P)=>{const y=g.creatureId?n.creatureById.get(g.creatureId)??null:null,E=g.fusionId?n.creatureById.get(g.fusionId)??null:null,N=Un(g,n)||(y==null?void 0:y.klass);return e.jsxs("div",{className:`pb-sprite-slot${y?"":" is-empty"}`,"data-slot":P+1,children:[y?e.jsx(Ln,{name:y.name,sprite:y.sprite,klass:N,size:"sm"}):e.jsx("span",{className:"pb-sprite-empty","aria-hidden":"true",children:"+"}),e.jsxs("span",{className:"pb-sprite-slot-label",children:["Slot ",P+1]}),e.jsx("span",{className:"pb-sprite-slot-name",children:y?`${y.name}${E?` + ${E.name}`:""}`:"Empty"})]},P)})}),e.jsx("div",{className:"pb-totals","aria-label":"Build totals",children:k.map(g=>e.jsxs("span",{className:"pb-total-chip",children:[e.jsx("em",{children:g.label}),e.jsx("strong",{children:g.value})]},g.key))})]})}),S(v,{kind:"atomic",id:"cover-provenance",units:2.6},()=>{const k=O.isShared?us(de):"Saved build, using gameplay data from the installed 2.0 game files and the Siralim Wiki.",g=de.sourceUrl,P=de.plannerUrl,y=O.record,E=[];return g&&E.push(e.jsx("a",{href:g,target:"_blank",rel:"noreferrer noopener",children:"Source"},"source")),P&&E.push(e.jsx("a",{href:P,target:"_blank",rel:"noreferrer noopener",children:"Planner link"},"planner")),O.isEdited&&y&&E.push(e.jsx(Ha,{to:`/?shared=${encodeURIComponent(y.slug)}`,children:"View approved build"},"approved")),e.jsxs("p",{className:"plan-origin",children:[e.jsx("strong",{children:"Where this build comes from:"})," ",k,".",O.isEdited&&e.jsxs(e.Fragment,{children:[" ",e.jsx("span",{className:"pb-edited-note",children:"Locally edited copy — original approved plan unchanged."})]}),E.length>0&&e.jsxs(e.Fragment,{children:[" ",e.jsx("span",{className:"plan-origin-links",children:E.map((N,M)=>e.jsxs(u.Fragment,{children:[M>0&&" · ",N]},M))})]})]})});const z=Math.max(1,i.sections.filter(k=>k==="summary"||k==="overview"?!0:k==="route"?l.phases.length>0:k==="shopping"?l.shopping.length>0:k==="sources"?i.detail.sources!=="off":!0).length-1);if(S(v,{kind:"atomic",id:"cover-contents",units:2.2+z*1.05},(k,g)=>e.jsxs("nav",{className:"pb-toc","aria-label":"Contents",children:[e.jsx("h2",{className:"pb-cover-h2",children:"Contents"}),e.jsx("ol",{className:"pb-toc-list",children:g.toc.map(P=>e.jsx("li",{children:e.jsxs("button",{type:"button",className:"pb-toc-row","data-section":P.sectionId,"data-page":P.page,onClick:()=>a.onJumpToSection(P.sectionId),children:[e.jsx("span",{className:"pb-toc-label",children:P.label}),e.jsx("span",{className:"pb-toc-dots","aria-hidden":"true"}),e.jsxs("span",{className:"pb-toc-page",children:["p. ",P.page]})]})},P.sectionId))})]})),H.length>0&&S(v,{kind:"atomic",id:"cover-pilot-key",units:2+H.reduce((k,g)=>k+1.1+ke(g.text,110)*.62,0)},()=>e.jsxs("section",{className:"pb-pilot-summary",children:[e.jsx("h2",{className:"pb-cover-h2",children:"Summary & piloting"}),e.jsx("div",{className:"pb-pilot-key-notes",children:H.map(k=>e.jsxs("div",{className:"pb-pilot-note",children:[e.jsx("span",{className:"plan-label",children:k.label}),e.jsx("p",{children:k.text})]},k.key))})]})),A){const k=le.map(({slot:b,i:W})=>{const V=b.creatureId?n.creatureById.get(b.creatureId)??null:null,Ie=b.fusionId?n.creatureById.get(b.fusionId)??null:null,Le=b.artifactTraitId?n.traitById.get(b.artifactTraitId)??null:null,Ke=b.nether.enabled?b.nether.traitIds.filter(Boolean).map(we=>{var Pe;return((Pe=n.traitById.get(we))==null?void 0:Pe.name)??""}).filter(Boolean):[],be=o.relics.find(we=>we.bearer===W&&we.relicId),We=be!=null&&be.relicId?n.relicById.get(be.relicId):null,Ce=b.artifact.typeId?n.artifactTypeById.get(b.artifact.typeId):null,Je=Ce||b.artifact.tier>1?`${(Ce==null?void 0:Ce.name)??"Artifact"} · T${b.artifact.tier}${b.artifact.extraUpgrade?"+":""}`:"—",ze=[Le==null?void 0:Le.name,Ke.length?`Nether: ${Ke.join(", ")}`:""].filter(Boolean).join(" · ");return{i:W,creature:V?`${V.name}${Ie?` + ${Ie.name}`:""}`:"empty",artText:Je,traitText:ze||"—",relic:We?We.name:"—"}});k.length===0?S(v,{kind:"atomic",id:"cover-overview-empty",units:2.4},()=>e.jsxs("div",{className:"pb-overview",children:[e.jsx("h2",{className:"pb-cover-h2",children:"At a glance"}),e.jsx("p",{className:"plan-none",children:"No creatures or gear planned in the six party slots yet."})]})):S(v,{kind:"rows",id:"cover-overview",headerUnits:3.8,rowUnits:k.map(b=>1.05+ke(`${b.creature} ${b.artText} ${b.traitText} ${b.relic}`,130)*.35)},b=>{const W=k.slice(b.rowStart??0,b.rowEnd??0);return e.jsxs("div",{className:"pb-overview",children:[!b.continued&&e.jsx("h2",{className:"pb-cover-h2",children:"At a glance"}),e.jsxs("table",{className:"plan-overview-table",children:[e.jsx("thead",{children:e.jsxs("tr",{children:[e.jsx("th",{children:"Slot"}),e.jsx("th",{children:"Creature + fusion"}),e.jsx("th",{children:"Artifact"}),e.jsx("th",{children:"Trait / Nether"}),e.jsx("th",{children:"Relic"})]})}),e.jsx("tbody",{children:W.map(V=>e.jsxs("tr",{children:[e.jsx("td",{className:"plan-num","data-label":"Slot",children:V.i+1}),e.jsx("td",{"data-label":"Creature",children:V.creature==="empty"?e.jsx("span",{className:"plan-muted-inline",children:"empty"}):e.jsx("strong",{children:V.creature})}),e.jsx("td",{"data-label":"Artifact",children:V.artText}),e.jsx("td",{"data-label":"Traits",children:V.traitText}),e.jsx("td",{"data-label":"Relic",children:V.relic})]},V.i))})]})]})}),le.length>0&&ge.length>0&&S(v,{kind:"atomic",id:"cover-empty-slots",units:1.4},()=>e.jsxs("p",{className:"plan-empty-slots",children:["Empty slots (",ge.length," of 6): ",ge.join(", "),"."]}));const g=bn(o,t).map(({perk:b})=>b.name),P=l.totals.perkPoints,y=o.anointments.map(b=>{var W;return((W=n.perkById.get(b))==null?void 0:W.name)??b}),E=o.relics.filter(b=>b.relicId).map(b=>{var W;return`${((W=n.relicById.get(b.relicId))==null?void 0:W.name)??"?"} (rank ${b.rank})`}),N=Object.entries(o.cardTargets).filter(([,b])=>b>0).map(([b,W])=>{var V;return`${((V=n.cardById.get(b))==null?void 0:V.family)??b} T${W}`}).join(", "),M=Object.entries(o.guildTargets).filter(([,b])=>b>0).map(([b,W])=>{var V;return`${((V=t.reference.guilds.find(Ie=>Ie.id===b))==null?void 0:V.name)??b} rank ${W}`}).join(", ");S(v,{kind:"atomic",id:"cover-overview-team",units:6.2},()=>e.jsxs("div",{className:"plan-overview-team",children:[e.jsxs("span",{children:[e.jsx("strong",{children:"Specialization"})," ",pe?pe.name:"Any specialization"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Perks"})," ",g.length?`${g.length} chosen · ${q(P)} pts${g.length?` · ${g.slice(0,5).join(", ")}`:""}`:"none"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Anointments"})," ",y.length?y.join(", "):"none"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Relics"})," ",E.length?E.join(", "):"none"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Card targets"})," ",N||"none"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Guild targets"})," ",M||"none"]})]}))}}if(_.has("slots")){const d=ne({input:{sectionId:"slots",tocLabel:"Party slots",kind:"slot",blocks:[]},kind:"slot"});if(le.length===0)S(d,{kind:"atomic",id:"slots-empty",units:2.4},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("h2",{children:"Party slots"}),e.jsx("p",{className:"plan-none",children:"No creatures or gear planned in the six party slots yet."})]}));else if(i.detail.slots==="compact"){S(d,{kind:"atomic",id:"slots-intro",units:2.8},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Party checklist"}),e.jsx("h2",{children:"Party slots"}),e.jsx("p",{children:"Compact checklist: one entry per filled slot, with planned traits, Artifact and Spell Gems only (empty slots and empty gear rows omitted)."})]}));const v=le.map(({slot:f})=>{const z=f.gems.filter(y=>y.spellId!=null||y.tier!==1||y.propertyIds.some(Boolean)).length,k=!!f.artifact.typeId||f.artifact.tier!==1||f.artifact.extraUpgrade||f.artifact.spellSlotId!=null||f.artifact.statSlots.some(Boolean)||f.artifact.trickSlots.some(Boolean)||f.artifactTraitId!=null,g=f.nether.enabled||f.nether.traitIds.some(Boolean)||f.nether.spellIds.some(Boolean)||f.nether.extraGemSlots>0||!!f.nether.note.trim();return 4.6+(!!(f.creatureId||f.fusionId||f.artifactTraitId||f.nether.traitIds.some(Boolean))?1:0)+(k?1.4:0)+(g?1:0)+z*.8+(f.notes.trim()?.8:0)});S(d,{kind:"rows",id:"slots-compact",headerUnits:0,rowUnits:v},f=>e.jsx("div",{className:"pb-compact-slots",children:le.slice(f.rowStart??0,f.rowEnd??0).map(({slot:z,i:k})=>e.jsx(Hs,{slot:z,slotIndex:k,data:t,index:n},k))}))}else le.forEach(({slot:v,i:f},z)=>{v.creatureId&&n.creatureById.get(v.creatureId);const k=v.gems.filter(P=>P.spellId!=null||P.tier!==1||P.propertyIds.some(Boolean)).length,g=26+(v.artifact.typeId||v.artifact.tier>1||v.artifact.statSlots.some(Boolean)||v.artifact.trickSlots.some(Boolean)?14:2)+k*1.7+(v.nether.enabled||v.nether.traitIds.some(Boolean)?7:0)+(v.notes.trim()?2:0);S(d,{kind:"atomic",id:`slot-${f}`,units:g,breakBefore:z>0},()=>e.jsx("div",{className:"plan-slots",children:e.jsx(Ds,{slot:v,slotIndex:f,build:o,data:t,index:n})}))})}if(_.has("team")){const d=ne({input:{sectionId:"team",tocLabel:"Team rules",kind:"team",blocks:[]},kind:"team"});if(i.preset==="compact"||i.detail.slots==="compact"){const v=1+(pe?1:0)+(Object.values(o.perkRanks||{}).some(f=>f>0)?1:0)+(o.anointments.length?1:0)+(o.relics.some(f=>f.relicId)?1:0)+(Object.values(o.cardTargets||{}).some(f=>f>0)?1:0)+(Object.values(o.guildTargets||{}).some(f=>f>0)?1:0);S(d,{kind:"atomic",id:"team-compact",units:3.2+v*1.7},()=>e.jsxs("div",{className:"pb-team-compact-wrap",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Team rules"}),e.jsx("h2",{children:"Team rules summary"}),e.jsx(Ys,{build:o,data:t,index:n})]}))}else{S(d,{kind:"atomic",id:"team-intro",units:2.6},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Team rules"}),e.jsx("h2",{children:"Team rules & reference"}),e.jsx("p",{children:"Full reference — specialization, perks, Anointments, Relics, card targets and Guild goals, checked against 2.0 rules."})]}));const v=bn(o,t).map(N=>N.perk),f=o.relics.reduce((N,M)=>{const b=M.relicId?n.relicById.get(M.relicId):null;return N+(b?b.ranks.filter(W=>W.rank<=M.rank).length:0)},0),z=Object.entries(o.cardTargets).filter(([,N])=>N>0).reduce((N,[M,b])=>{const W=n.cardById.get(M);return N+(W?W.tiers.filter(V=>V.tier<=Math.round(b)).length:1)},0),k=[{id:"team-spec",units:6.5+ke((pe==null?void 0:pe.description)??"",120)*.7,render:()=>e.jsx(Gs,{build:o,data:t,index:n})},{id:"team-perks",units:6+v.reduce((N,M)=>N+2.4+ke(M.text,80)*.55,0),render:()=>e.jsx(qs,{build:o,data:t,index:n})},{id:"team-anoint",units:6+o.anointments.reduce((N,M)=>{var b;return N+2.1+ke(((b=n.perkById.get(M))==null?void 0:b.text)??"",80)*.5},0),render:()=>e.jsx(Ks,{build:o,data:t,index:n})},{id:"team-relics",units:6+f*1.25+o.relics.length*1.8,render:()=>e.jsx(Ws,{build:o,data:t,index:n})},{id:"team-cards",units:6+z*1.35+Object.values(o.cardTargets).filter(N=>N>0).length*1.2,render:()=>e.jsx(Js,{build:o,index:n})},{id:"team-guilds",units:6+Object.values(o.guildTargets).filter(N=>N>0).length*2.3,render:()=>e.jsx(Vs,{build:o,data:t})}],g=k.slice(0,3),P=k.slice(3),y=g.reduce((N,M)=>N+M.units,0),E=P.reduce((N,M)=>N+M.units,0);S(d,{kind:"atomic",id:"team-first-half",units:y},()=>e.jsx(e.Fragment,{children:g.map(N=>e.jsx(u.Fragment,{children:N.render()},N.id))})),S(d,{kind:"atomic",id:"team-second-half",units:E,breakBefore:!0},()=>e.jsx(e.Fragment,{children:P.map(N=>e.jsx(u.Fragment,{children:N.render()},N.id))}))}}if(_.has("route")&&l.phases.length>0){const d=ne({input:{sectionId:"route",tocLabel:"Acquisition route",kind:"route",blocks:[]},kind:"route"});S(d,{kind:"atomic",id:"route-intro",units:3.2},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Acquisition route"}),e.jsx("h2",{children:"Acquisition route"}),e.jsxs("p",{children:["Follow in order; tick steps on screen as progress is made. ",i.detail.printTicks?"Current ticks are included in print.":"Printed boxes stay blank for paper tracking."," Steps use the categories, Realm Depth gates and sources from the 2.0 game data and wiki."]})]}));const v=new Set(xe.steps),f=[];for(const z of l.phases){const k=U.phases.find(P=>P.phaseId===z.meta.id)??{phaseId:z.meta.id,title:z.meta.title,band:z.meta.band,total:z.steps.length,done:0,pct:0,keys:[]},g=[];z.steps.forEach((P,y)=>{const E=c.steps.find(b=>b.phaseId===z.meta.id&&b.stepIndex===y),N=(E==null?void 0:E.key)??`step:${z.meta.id}:${P.kind}:${P.id}`,M=(E==null?void 0:E.number)??0;i.hideCompleted&&v.has(N)||g.push({step:P,key:N,number:M})}),g.length>0&&f.push({phase:z,items:g,phaseProgress:k})}f.length===0&&i.hideCompleted&&S(d,{kind:"atomic",id:"route-all-done",units:2},()=>e.jsx("p",{className:"plan-none",children:"All acquisition route steps are checked off."}));for(const{phase:z,items:k,phaseProgress:g}of f)S(d,{kind:"rows",id:`route-${z.meta.id}`,headerUnits:4.1,rowUnits:k.map(({step:y})=>1.25+(y.title.length>52?.7:0)+(y.where||y.cost||y.gate?.45:0))},y=>{const E=k.slice(y.rowStart??0,y.rowEnd??0);return e.jsxs("div",{className:"pb-route-block",children:[e.jsxs("div",{className:"pb-phase-head",children:[e.jsxs("div",{className:"pb-phase-title",children:[e.jsx("span",{className:"pb-phase-band",children:z.meta.band}),e.jsxs("h3",{children:[z.meta.title,y.continued?" (continued)":""]})]}),!y.continued&&e.jsx("p",{className:"pb-phase-summary",children:z.meta.summary}),!y.continued&&z.meta.milestones.length>0&&e.jsx("p",{className:"pb-milestones",children:z.meta.milestones.join(" · ")}),e.jsxs("div",{className:"pb-phase-progress","aria-label":`${z.meta.title} progress: ${g.done} of ${g.total} done`,children:[e.jsxs("span",{className:"pb-phase-progress-text",children:[g.done,"/",g.total," done · ",g.pct,"%"]}),e.jsx("span",{className:"pb-progress-track","aria-hidden":"true",children:e.jsx("span",{className:"pb-progress-fill",style:{width:`${g.pct}%`}})})]})]}),e.jsx("ol",{className:"pb-steps",children:E.map(({step:N,key:M,number:b})=>{const W=v.has(M);return e.jsxs("li",{className:`pb-step-row${W?" is-done":""}`,id:Sa("step",M),"data-check-key":M,onClick:()=>a.onToggleStep(M),children:[e.jsx("button",{type:"button",role:"checkbox","aria-checked":W,"aria-label":`${W?"Uncheck":"Check"} step ${b}: ${N.title}`,className:`pb-check${W?" is-done motion-check-stamp":""}`,onClick:V=>{V.stopPropagation(),a.onToggleStep(M)},children:W&&e.jsx(za,{size:11,"aria-hidden":"true"})}),e.jsx("span",{className:"pb-step-no",children:b}),e.jsxs("span",{className:"pb-step-main",children:[e.jsx("strong",{children:N.title}),(N.where||N.cost||N.gate)&&e.jsxs("span",{className:"pb-step-meta",children:[N.where&&e.jsx("span",{children:N.where}),N.cost&&e.jsx("span",{children:N.cost}),N.gate&&e.jsx("span",{children:N.gate})]})]})]},M)})})]})})}if(_.has("shopping")&&l.shopping.length>0){const d=ne({input:{sectionId:"shopping",tocLabel:"Shopping list",kind:"shopping",blocks:[]},kind:"shopping"}),v=l.shopping.reduce((g,P)=>g+P.items.length,0);S(d,{kind:"atomic",id:"shopping-intro",units:3},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Shopping list"}),e.jsx("h2",{children:"Shopping list"}),e.jsxs("p",{children:["Everything the selected pieces require, aggregated by quantity and source. Total entries: ",v,". ",i.detail.printTicks?"Current ticks are included in print.":"Printed boxes stay blank."]})]}));const f=new Set(xe.shop),z=i.preset==="full";let k=!1;for(const g of l.shopping){const P=g.items.map((y,E)=>{const M=(c.shopKeyByCategory.get(g.category)??[])[E]??`${g.category}|${y.id}`;return{item:y,key:M}}).filter(({key:y})=>!(i.hideCompleted&&f.has(y)));P.length!==0&&(k=!0,S(d,{kind:"rows",id:`shop-${g.category}`,headerUnits:2.1,rowUnits:P.map(({item:y})=>1.25+ke(`${y.where} ${y.cost??""} ${z?y.note??"":""}`,95)*.45)},y=>{const E=P.slice(y.rowStart??0,y.rowEnd??0);return e.jsxs("div",{className:"pb-shop-block",children:[e.jsxs("h3",{className:"pb-shop-cat",children:[g.category,y.continued?" (continued)":""," ",e.jsxs("span",{children:[g.items.length," item",g.items.length===1?"":"s"]})]}),e.jsx("ul",{className:"pb-shop-list",children:E.map(({item:N,key:M})=>{const b=f.has(M);return e.jsxs("li",{className:`pb-shop-row${b?" is-done":""}`,id:Sa("shop",M),"data-check-key":M,onClick:()=>a.onToggleShop(M),children:[e.jsx("button",{type:"button",role:"checkbox","aria-checked":b,"aria-label":`${b?"Uncheck":"Check"} shopping item ${N.name}`,className:`pb-check${b?" is-done motion-check-stamp":""}`,onClick:W=>{W.stopPropagation(),a.onToggleShop(M)},children:b&&e.jsx(za,{size:11,"aria-hidden":"true"})}),e.jsx("span",{className:"pb-shop-name",children:N.name}),e.jsx("span",{className:"pb-shop-qty",children:N.qty}),e.jsxs("span",{className:"pb-shop-where",children:[N.where,N.cost?` · ${N.cost}`:"",z&&N.note?` — ${N.note}`:""]})]},M)})})]})}))}!k&&i.hideCompleted&&S(d,{kind:"atomic",id:"shopping-all-done",units:2},()=>e.jsx("p",{className:"plan-none",children:"All shopping items are checked off."}))}if(_.has("sources")&&i.detail.sources!=="off"){const d=[...I.party.flatMap(v=>v.items),...I.team];if(d.length>0){const v=i.detail.sources,f=Xs(d),z=d.filter(y=>y.claims.length===0).length,k=f.size,g=ne({input:{sectionId:"sources",tocLabel:v==="index"?"Sources & citations":"Sources & evidence",kind:"sources",blocks:[]},kind:"sources"});S(g,{kind:"atomic",id:"sources-intro",units:3},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Sources"}),e.jsx("h2",{children:v==="index"?"Sources & citations":"Sources & evidence"}),e.jsx("p",{children:v==="index"?`${k} unique citation${k===1?"":"s"} across ${d.length} item${d.length===1?"":"s"} · ${z} item${z===1?"":"s"} with unknown source. Compact citation numbers reference the deduped claims inline.`:`Full claim cards with confidence, evidence and URLs · ${z} of ${d.length} item${d.length===1?"":"s"} with unknown source.`})]}));const P=[...I.party.map(y=>({key:`slot-${y.slotIndex}`,heading:y.heading,items:y.items})).filter(y=>y.items.length>0),...I.team.length>0?[{key:"team",heading:"Team & rules",items:I.team}]:[]];if(v==="index")for(const y of P)S(g,{kind:"rows",id:`src-index-${y.key}`,headerUnits:2.3,rowUnits:y.items.map(E=>{const N=E.claims.map(M=>`${M.label} ${M.cost??""} ${M.prerequisites??""} ${M.evidence??""}`).join(" ");return 1.4+E.claims.length*1.3+ke(N,100)*.75})},E=>{const N=y.items.slice(E.rowStart??0,E.rowEnd??0);return e.jsxs("div",{className:"plan-source-group",children:[e.jsxs("h3",{className:"plan-source-group-title",children:[y.heading,E.continued?" (continued)":""]}),N.map((M,b)=>e.jsx(Qs,{item:M,citationNumbers:f},`${M.key}-${E.rowStart??0}-${b}`))]})});else for(const y of P){S(g,{kind:"atomic",id:`src-full-head-${y.key}`,units:2},()=>e.jsx("h3",{className:"plan-source-group-title",children:y.heading}));for(const E of y.items){const N=E.claims,M=`src-full-${y.key}-${E.key}`;if(N.length===0){S(g,{kind:"atomic",id:M,units:2.6},()=>e.jsxs("div",{className:"plan-source-item is-full",children:[e.jsx("h4",{className:"plan-source-item-title",children:E.title}),e.jsx("p",{className:"plan-muted-line plan-source-unknown",children:"Unknown — no source recorded for this item in the 2.0 snapshot."})]}));continue}S(g,{kind:"rows",id:M,headerUnits:2.4,rowUnits:N.map(b=>5.2+ke(`${b.label} ${b.detail??""} ${b.location??""} ${b.cost??""} ${b.prerequisites??""} ${b.evidenceUrl??""}`,74)*1.08)},b=>{const W=N.slice(b.rowStart??0,b.rowEnd??0);return e.jsxs("div",{className:"plan-source-item is-full",children:[e.jsxs("h4",{className:"plan-source-item-title",children:[E.title,b.continued?" (continued)":""]}),e.jsx("div",{className:"source-list pb-full-claim-list",children:W.map((V,Ie)=>e.jsx(Zs,{claim:V,data:t},`${V.kind}-${b.rowStart??0}-${Ie}`))})]})})}}}}if(_.has("commentary")&&je.length>0){const d=ne({input:{sectionId:"commentary",tocLabel:"Author commentary & macros",kind:"commentary",blocks:[]},kind:"commentary"});S(d,{kind:"atomic",id:"commentary-intro",units:3.1},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Author commentary"}),e.jsx("h2",{children:"Author commentary & macros"}),e.jsx("p",{children:"Strategy, opening and turn order, combo macros, priorities, matchups, weaknesses, gate notes and revision history written for this build."})]}));const v=Ms(je);S(d,{kind:"rows",id:"commentary-rows",headerUnits:1.9,rowUnits:v.rowUnits},f=>{const z=v.rows.slice(f.rowStart??0,f.rowEnd??0);return e.jsxs("div",{className:"pb-commentary",children:[e.jsx("h3",{className:"pb-subhead pb-commentary-head",children:f.continued?"Author commentary & macros (continued)":"Author notes"}),z.map((k,g)=>e.jsx("div",{className:`pb-commentary-row pb-commentary-${k.kind}`,children:k.items.map(P=>e.jsxs("div",{className:"pb-commentary-item",children:[e.jsxs("span",{className:"plan-label",children:[P.label,P.continued?" (continued)":""]}),e.jsx("p",{children:P.text})]},P.key))},`${f.rowStart??0}-${g}`))]})})}if(_.has("notes")){const d=ne({input:{sectionId:"notes",tocLabel:"Build notes & optimizer record",kind:"notes",blocks:[]},kind:"notes"});S(d,{kind:"atomic",id:"notes-intro",units:2.8},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Notes"}),e.jsx("h2",{children:"Build notes & optimizer record"}),e.jsx("p",{children:"Local build notes and the optimizer record saved with this build. Shared summary and piloting notes live once in Summary & piloting."})]})),S(d,{kind:"atomic",id:"notes-editor",units:1.8},()=>e.jsx(Ca,{notes:o.notes,onSave:a.onSaveNotes,readOnlyHint:"Saved with the build — shared with Workbench and exports."})),X.localParagraphs.length>0&&S(d,{kind:"rows",id:"notes-local",headerUnits:2.1,rowUnits:X.localParagraphs.map(v=>.8+ke(v,105)*.7)},v=>{const f=X.localParagraphs.slice(v.rowStart??0,v.rowEnd??0);return e.jsxs("div",{className:"pb-note-block",children:[e.jsxs("h3",{children:["Build notes",v.continued?" (continued)":""]}),f.map((z,k)=>e.jsx("p",{children:z},k))]})}),X.optimizerLines.length>0&&S(d,{kind:"rows",id:"notes-optimizer",headerUnits:2.2,rowUnits:X.optimizerLines.map(v=>.8+ke(v,100)*.6)},v=>{const f=X.optimizerLines.slice(v.rowStart??0,v.rowEnd??0);return e.jsxs("div",{className:"pb-note-block pb-optimizer-record",children:[e.jsxs("h3",{children:["Optimizer record",v.continued?" (continued)":""]}),e.jsx("ul",{className:"pb-optimizer-list",children:f.map((z,k)=>e.jsx("li",{children:z},k))})]})}),X.localParagraphs.length===0&&X.optimizerLines.length===0&&S(d,{kind:"atomic",id:"notes-empty",units:1.8},()=>e.jsx("p",{className:"plan-none",children:"No local build notes or optimizer record saved yet. Use the editor above to add notes to this build."}))}if(_.has("pilot")){const d=ne({input:{sectionId:"pilot",tocLabel:"Pilot notes",kind:"pilot",blocks:[]},kind:"pilot"});S(d,{kind:"atomic",id:"pilot-intro",units:2.6},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Pilot notes"}),e.jsx("h2",{children:"Pilot notes"}),e.jsx("p",{children:"Shared setup and piloting notes plus custom notes edited inline on the build (no separate notes store)."})]}));const v=!ae&&je.length>0;je.length>0&&v&&S(d,{kind:"rows",id:"pilot-shared",headerUnits:1.8,rowUnits:je.map(f=>.9+ke(f.text,95)*.6)},f=>{const z=je.slice(f.rowStart??0,f.rowEnd??0);return e.jsxs("section",{className:"pb-pilot-summary",children:[e.jsx("h3",{className:"pb-cover-h2",children:"Shared summary & piloting"}),e.jsx("div",{className:"pb-pilot-more-list",children:z.map(k=>e.jsxs("div",{className:"pb-pilot-more-item",children:[e.jsx("span",{className:"plan-label",children:k.label}),e.jsx("p",{children:k.text})]},k.key))})]})}),X.localParagraphs.length>0&&S(d,{kind:"atomic",id:"pilot-custom-notes",units:1.8+X.localParagraphs.reduce((f,z)=>f+.8+ke(z,105)*.7,0)},()=>e.jsxs("div",{className:"pb-note-block",children:[e.jsx("h3",{children:"Custom pilot notes (from build notes)"}),X.localParagraphs.map((f,z)=>e.jsx("p",{children:f},z))]})),_.has("notes")?S(d,{kind:"atomic",id:"pilot-notes-link",units:1},()=>e.jsx("p",{className:"plan-muted-line",children:"Build notes are editable inline in the Notes section and Workbench."})):S(d,{kind:"atomic",id:"pilot-editor",units:1.8},()=>e.jsx(Ca,{notes:o.notes,onSave:a.onSaveNotes,readOnlyHint:"Uses the build's Notes field — shared with Workbench, Notes and exports."}))}if(_.has("numbers")&&j){const d=j.expected,v=Array.isArray(d==null?void 0:d.combatants)?d.combatants:[];if(v.some(z=>z.side==="ally")){const z=ne({input:{sectionId:"numbers",tocLabel:"Simulator & benchmarks",kind:"numbers",blocks:[]},kind:"numbers"}),k=d.waves!=null||d.clearTurns!=null,g=k||h.objective!=="clear"?h:{...h,kind:"fallback-dummy",objective:"dummy"},P=Oa(g),y=os(g.objectiveMode??r.objective),E=g.objective==="dummy"?"training dummy (no enemy turns)":ls(y,g.survivalTurns??r.survivalTurns),N=Sn(r.instability??0),M=va(r.difficulty??0),b=Ns({data:t,index:n,targetRd:r.realmDepth,targetLevel:r.level,baseOptions:r}),W={damage:"Damage",ttk:"TTK",speed:"Speed",survivability:"Survive",worstSurvival:"Worst",control:"Control",consistency:"Reliability",acquisition:"Cost"},V=zs.map($=>({id:$.id,label:$.label,optimizes:$.tagline,sacrifices:$.sacrifices,objectiveLabel:$.objective==="no-loss"?"No-loss objective":$.objective==="survival"?`Survive ${$.survivalTurns??5} turns`:null,weightSummary:Object.entries($.weights).filter(([,R])=>typeof R=="number"&&Number.isFinite(R)&&Number(R)>0).map(([R,D])=>`${W[R]??R} ${Math.round(Number(D))}`).join(" · "),softCost:$.softCost,hardRd:$.hardRd})),Ie=Ss,Le=Array.isArray((Y=t.scenarios)==null?void 0:Y.scenarios)?t.scenarios.scenarios:[],Ke=(()=>{const $=new Map;for(const D of Le)D!=null&&D.category&&$.set(D.category,($.get(D.category)??0)+1);const R={realm:"Realm",story:"Story",nether:"Nether boss",gate:"Gate",master:"Master",falsegod:"False God"};return[...$.entries()].map(([D,Z])=>({label:R[D]??D,count:Z}))})(),be=k?d.waves??1:0,We=k?d.wavesCleared??(d.clearTurns!=null?be:0):0,Ce=d.clearTurns??d.ttkTurns,Je=d.encounterHp??d.targetHp,ze=Array.isArray(d.perTurn)?d.perTurn:[],we=Array.isArray(d.breakdown)?d.breakdown.slice(0,8):[],Pe=Array.isArray(d.log)?d.log:[],De=k&&be>1?mi(ze,v,be):[],Se=ps(j),te=j.enemyCoverage,ue=[...new Set([...h.warnings,...Se.warnings])],fe=[...new Set([...h.unmodeled??[],...Se.unmodeled])],se=(()=>{var R,D,Z,He;const $=[];return(R=r.baseline)!=null&&R.guildBonuses&&$.push("Guild bonuses"),(D=r.baseline)!=null&&D.mastery&&$.push("Max Mastery"),(Z=r.baseline)!=null&&Z.knowledge&&$.push("Knowledge rank C"),(He=r.baseline)!=null&&He.personality&&$.push("Optimal Personality"),$.length?$.join(", "):"Neutral baselines"})(),ye=B!=null&&B.capturedAt?Xe(B.capturedAt):Xe(ee);S(z,{kind:"atomic",id:"num-head",units:4.8},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Simulator & benchmarks"}),e.jsx("h2",{children:"Simulator & benchmarks"}),e.jsxs("p",{children:[P.label," — ",P.detail,". Objective: ",E,". Deterministic engine estimate; actual game results can differ."]}),e.jsx(ni,{badges:P.badges})]})),S(z,{kind:"atomic",id:"num-strip",units:6.2},()=>e.jsxs("div",{className:"pb-sim-strip","aria-label":"Simulator settings",children:[e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Scenario"}),e.jsx("strong",{children:P.label})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Kind"}),e.jsx("strong",{children:g.kind})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Objective"}),e.jsx("strong",{children:E})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Horizon"}),e.jsxs("strong",{children:[r.horizon," turns"]})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Gear"}),e.jsx("strong",{children:r.gearMode==="max"?"Max gear":"Benchmark gear"})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Baselines"}),e.jsx("strong",{children:se})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Levels"}),e.jsxs("strong",{children:["Ally ",g.allyLevel," / Enemy ",g.enemyLevel]})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Realm Depth"}),e.jsx("strong",{children:g.realmDepth})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Difficulty"}),e.jsx("strong",{children:M})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Instability"}),e.jsx("strong",{children:N.level===0?"0 (Off)":`${N.level} / 5`})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Captured"}),e.jsx("strong",{children:ye})]})]})),S(z,{kind:"atomic",id:"num-context",units:10.8},()=>e.jsxs("div",{className:"pb-v42-context",children:[e.jsx(li,{gearMode:r.gearMode,baselines:se.split(", "),horizon:r.horizon,level:g.allyLevel,difficultyLabel:M}),e.jsx(ai,{meta:N})]})),S(z,{kind:"atomic",id:"num-metrics",units:10.2},()=>{var $,R,D;return e.jsxs(e.Fragment,{children:[e.jsxs("div",{className:"pb-metrics",children:[k?e.jsxs(e.Fragment,{children:[e.jsxs("div",{children:[e.jsx("span",{children:"Damage to clear"}),e.jsx("strong",{children:Re(d.totalDamage)}),e.jsxs("em",{children:[Re(j.worst.totalDamage)," – ",Re(j.best.totalDamage)," bounds · target HP ",Re(d.targetHp)," / total ",Re(Je)]})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Turns to clear"}),e.jsx("strong",{children:Ce!=null?`${Ce} turn${Ce===1?"":"s"}`:"Not cleared in horizon"}),e.jsxs("em",{children:[We,"/",be," wave",be===1?"":"s"," cleared · ",q(d.enemyHpRemainingPct),"% enemy HP left"]})]})]}):e.jsxs(e.Fragment,{children:[e.jsxs("div",{children:[e.jsx("span",{children:"Expected damage"}),e.jsx("strong",{children:Re(d.totalDamage)}),e.jsxs("em",{children:[Re(j.worst.totalDamage)," – ",Re(j.best.totalDamage)," bounds"]})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Time to kill"}),e.jsx("strong",{children:d.ttkTurns!=null?`${d.ttkTurns} turn${d.ttkTurns===1?"":"s"}`:"Not in horizon"}),e.jsxs("em",{children:["target HP ",Re(d.targetHp)]})]})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Team HP left"}),e.jsxs("strong",{children:[d.teamHpRemainingPct,"%"]}),e.jsxs("em",{children:["took ",Re(d.damageTaken)," · ",d.deaths," deaths"]})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Consistency"}),e.jsxs("strong",{children:[Math.round(j.worst.totalDamage/Math.max(1,d.totalDamage)*100),"%"]}),e.jsx("em",{children:"floor vs expected"})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Modeled coverage"}),e.jsxs("strong",{children:[(($=j.coverage)==null?void 0:$.pct)??0,"%"]}),e.jsxs("em",{children:[((R=j.coverage)==null?void 0:R.modeled)??0,"/",((D=j.coverage)==null?void 0:D.total)??0," effects"]})]})]}),k&&e.jsxs("p",{className:"pb-cov-note",children:["Fights end when all ",be," wave",be===1?"":"s"," are cleared; unused turns count as zero and damage credit is capped at enemy HP."]})]})}),we.length>0&&S(z,{kind:"atomic",id:"num-breakdown",units:2.6+we.length*1.16},()=>e.jsxs(e.Fragment,{children:[e.jsx("h3",{className:"pb-subhead",children:"Damage by source"}),e.jsx("div",{className:"pb-breakdown pb-v42-breakdown",children:we.map($=>e.jsxs("div",{className:"pb-v42-break-row",children:[e.jsx("span",{children:$.source}),e.jsx("span",{className:"pb-v42-break-track","aria-hidden":"true",children:e.jsx("span",{style:{width:`${Math.max(2,Math.min(100,$.pct))}%`}})}),e.jsxs("em",{children:[Re($.amount)," · ",$.pct,"%"]})]},$.source))})]})),ze.length>0&&(S(z,{kind:"atomic",id:"num-chart",units:15.5},()=>e.jsxs(e.Fragment,{children:[e.jsx("h3",{className:"pb-subhead",children:"HP across turns"}),e.jsx(ti,{perTurn:ze,wavesTotal:be,waveNums:De})]})),S(z,{kind:"rows",id:"num-turns",headerUnits:2.3,rowUnits:ze.map(()=>1.25)},$=>{const R=ze.slice($.rowStart??0,$.rowEnd??0);return e.jsxs(e.Fragment,{children:[e.jsxs("h3",{className:"pb-subhead",children:["Turn-by-turn",$.continued?" (continued)":""]}),e.jsxs("table",{className:"plan-overview-table pb-num-table",children:[e.jsx("thead",{children:e.jsxs("tr",{children:[e.jsx("th",{children:"Turn"}),be>1&&e.jsx("th",{children:"Wave"}),e.jsx("th",{children:"Damage"}),e.jsx("th",{children:"Damage taken"}),e.jsx("th",{children:"Enemy HP"}),e.jsx("th",{children:"Team HP"})]})}),e.jsx("tbody",{children:R.map((D,Z)=>{const He=($.rowStart??0)+Z;return e.jsxs("tr",{children:[e.jsx("td",{children:D.turn}),be>1&&e.jsx("td",{children:De[He]!=null?`Wave ${De[He]}`:"—"}),e.jsx("td",{children:q(D.damage)}),e.jsx("td",{children:q(D.damageTaken)}),e.jsxs("td",{children:[D.enemyHpRemainingPct,"%"]}),e.jsxs("td",{children:[D.teamHpRemainingPct,"%"]})]},D.turn)})})]})]})}));const ve=((L=j.coverage)==null?void 0:L.ignored)??[],Te=(te==null?void 0:te.ignored)??[],Be=!!te&&(te.total>0||Te.length>0);if(i.detail.coverage==="brief"){if(ve.length>0||Be||ue.length>0||fe.length>0){const R=2.6+(ve.length?1:0)+(Be?1:0)+(ue.length?1:0)+(fe.length?1:0);S(z,{kind:"atomic",id:"num-coverage",units:R},()=>e.jsxs("div",{className:"pb-coverage",children:[e.jsx("h3",{className:"pb-subhead",children:"Coverage summary"}),ve.length>0&&e.jsxs("p",{className:"pb-cov-note",children:[e.jsx("strong",{children:"Unmodeled build effects:"})," ",ve.slice(0,6).join(", "),ve.length>6?` (+${ve.length-6} more)`:"","."]}),Be&&te&&e.jsxs("p",{className:"pb-cov-note",children:[e.jsx("strong",{children:"Enemy coverage:"})," ",te.pct,"% modeled (",te.modeled,"/",te.total,")",Te.length>0?` · unmodeled: ${Te.slice(0,4).join(", ")}${Te.length>4?` (+${Te.length-4} more)`:""}`:"","."]}),ue.length>0&&e.jsxs("p",{className:"pb-cov-note",children:[e.jsx("strong",{children:"Scenario warnings:"})," ",ue.slice(0,3).join(" · "),ue.length>3?` (+${ue.length-3} more)`:"","."]}),fe.length>0&&e.jsxs("p",{className:"pb-cov-note",children:[e.jsx("strong",{children:"Scenario unmodeled notes:"})," ",fe.slice(0,3).join(" · "),fe.length>3?` (+${fe.length-3} more)`:"","."]})]}))}}else{const $=[];$.push({key:"player-summary",strong:"Player effects:",text:`${((K=j.coverage)==null?void 0:K.modeled)??0}/${((F=j.coverage)==null?void 0:F.total)??0} modeled (${((ce=j.coverage)==null?void 0:ce.pct)??0}%)`}),ve.forEach((R,D)=>$.push({key:`ignored-${D}`,strong:"Unmodeled build effect:",text:R})),Be&&te&&($.push({key:"enemy-summary",strong:"Enemy coverage:",text:`${te.pct}% modeled (${te.modeled}/${te.total})`}),Te.forEach((R,D)=>$.push({key:`enemy-ignored-${D}`,strong:"Unmodeled enemy effect:",text:R}))),ue.forEach((R,D)=>$.push({key:`warning-${D}`,strong:"Scenario warning:",text:R})),fe.forEach((R,D)=>$.push({key:`unmodeled-${D}`,strong:"Scenario unmodeled:",text:R})),S(z,{kind:"rows",id:"num-coverage",headerUnits:2.2,rowUnits:$.map(R=>1+ke(R.text,95)*.65)},R=>{const D=$.slice(R.rowStart??0,R.rowEnd??0);return e.jsxs("div",{className:"pb-coverage",children:[e.jsxs("h3",{className:"pb-subhead",children:["Coverage & unmodeled",R.continued?" (continued)":""]}),e.jsx("ul",{className:"pb-cov-list",children:D.map(Z=>e.jsxs("li",{className:"pb-cov-note",children:[e.jsx("strong",{children:Z.strong})," ",Z.text]},Z.key))})]})})}if(S(z,{kind:"atomic",id:"num-ladder",units:16.5},()=>e.jsx(si,{ladder:b})),S(z,{kind:"atomic",id:"num-presets",units:3.2+Math.ceil(V.length/2)*5.6},()=>e.jsx(ii,{presets:V,defaultId:Ie})),S(z,{kind:"atomic",id:"num-depth",units:19},()=>e.jsx(oi,{objectives:fs(),scenarioCount:Le.length,categoryCounts:Ke})),i.assumptions==="summary")S(z,{kind:"atomic",id:"num-assumptions",units:2.5+Se.summary.length*1.55},()=>e.jsxs("div",{className:"pb-assumptions-block",children:[e.jsx("h3",{className:"pb-subhead",children:"Modeled formulas & assumptions (summary)"}),e.jsx("ul",{className:"pb-assumptions",children:Se.summary.map(($,R)=>e.jsx("li",{children:$},R))}),e.jsx("p",{className:"pb-cov-note",children:"Full registry-backed modeling rules are included when Assumptions is set to Full in the sheet options."})]}));else if(i.assumptions==="full"){S(z,{kind:"atomic",id:"num-assumptions-head",units:2.6},()=>e.jsxs("div",{className:"pb-section-lead pb-assumptions-head",children:[e.jsx("h3",{className:"pb-subhead",children:"Modeled formulas & assumptions (full appendix)"}),e.jsxs("p",{className:"pb-cov-note",children:["Categorized registry-backed modeling rules used by the deterministic simulator (",Se.totalCount," entries)."]})]}));for(const $ of Se.full)S(z,{kind:"rows",id:`num-assumption-${$.category}`,headerUnits:2.2,rowUnits:$.entries.map(R=>2.1+ke(`${R.headline??""} ${R.headline&&R.headline!==R.text?R.text:""}`,92)*.8)},R=>{const D=$.entries.slice(R.rowStart??0,R.rowEnd??0);return e.jsxs("div",{className:"pb-assumption-cat",children:[e.jsxs("h4",{className:"pb-subhead pb-assumption-cat-title",children:[$.label,R.continued?" (continued)":""]}),e.jsx("ul",{className:"pb-assumptions pb-assumption-list",children:D.map(Z=>e.jsxs("li",{children:[e.jsx("strong",{children:Z.headline||Z.text}),Z.headline&&Z.headline!==Z.text&&e.jsxs(e.Fragment,{children:[" — ",Z.text]}),e.jsxs("span",{className:"pb-assumption-meta",children:[" (",ys[Z.confidence]??Z.confidence," · ",Z.source,")"]})]},Z.id))})]})});Se.extras.length>0&&S(z,{kind:"rows",id:"num-assumption-extras",headerUnits:2,rowUnits:Se.extras.map($=>1.6+ke($,95)*.7)},$=>{const R=Se.extras.slice($.rowStart??0,$.rowEnd??0);return e.jsxs("div",{className:"pb-assumption-cat",children:[e.jsxs("h4",{className:"pb-subhead pb-assumption-cat-title",children:["Additional simulation notes",$.continued?" (continued)":""]}),e.jsx("ul",{className:"pb-assumptions pb-assumption-list",children:R.map((D,Z)=>e.jsx("li",{children:D},Z))})]})})}i.detail.turnLog&&Pe.length>0&&S(z,{kind:"rows",id:"num-turnlog",headerUnits:2.2,rowUnits:Pe.map($=>1.1+ke($,100)*.65)},$=>{const R=Pe.slice($.rowStart??0,$.rowEnd??0);return e.jsxs("div",{className:"pb-turnlog-block",children:[e.jsxs("h3",{className:"pb-subhead",children:["Full turn log",$.continued?" (continued)":""]}),e.jsx("ol",{className:"pb-turnlog",start:($.rowStart??0)+1,children:R.map((D,Z)=>e.jsx("li",{children:D},Z))})]})})}}if(Q.length>0){const d=Q[Q.length-1],v=(()=>{var k,g,P,y;const z=[];return(k=r.baseline)!=null&&k.guildBonuses&&z.push("Guild bonuses"),(g=r.baseline)!=null&&g.mastery&&z.push("Max Mastery"),(P=r.baseline)!=null&&P.knowledge&&z.push("Knowledge rank C"),(y=r.baseline)!=null&&y.personality&&z.push("Optimal Personality"),z.length?z.join(", "):"Neutral baselines"})();S(d,{kind:"atomic",id:"colophon",units:7},()=>e.jsxs("section",{className:"pb-colophon","aria-label":"Colophon and metadata",children:[e.jsx("h2",{className:"pb-cover-h2",children:"Colophon & metadata"}),e.jsxs("dl",{className:"pb-colophon-list",children:[e.jsxs("div",{children:[e.jsx("dt",{children:"Build"}),e.jsxs("dd",{children:[o.name||"Untitled build"," · updated ",Xe(o.updatedAt)]})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Data snapshot"}),e.jsxs("dd",{children:[t.meta.snapshot," · game build ",t.meta.steamBuildId||"—"," · ruleset ",t.meta.ruleset||"2.0"]})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Snapshot"}),e.jsx("dd",{children:B!=null&&B.capturedAt?`Captured ${Xe(B.capturedAt)} (${B.source})`:"Captured when printing, sharing or exporting."})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Output"}),e.jsxs("dd",{children:[hn[i.preset].label," preset · ",i.pageSize==="letter"?"US Letter":"A4"," · ",i.margins==="narrow"?"9 mm narrow":"12 mm standard"," margins · ",i.colorMode==="ink"?"ink-friendly":"colour"," · assumptions ",i.assumptions]})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Simulator"}),e.jsxs("dd",{children:[m.label," (",h.kind,") · ",r.horizon," turns · ",r.gearMode==="max"?"max gear":"benchmark gear (T50 Artifact, max gems, no Relics/cards/Guilds/Nether)"," · ",v," · ally Lv ",h.allyLevel," / enemy Lv ",h.enemyLevel," · RD ",h.realmDepth," · Instability ",Sn(r.instability??0).level===0?"0 (Off)":`${Sn(r.instability??0).level} / 5`," · Difficulty ",va(r.difficulty??0)]})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Progress"}),e.jsx("dd",{children:"Check-offs stay local and private to this device; printed boxes are blank unless Print current ticks is enabled."})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Credits"}),e.jsx("dd",{children:"Siralim Atlas — deterministic simulator and Playbook · gameplay data from the installed 2.0 game files and the Siralim Wiki."})]})]})]}))}return{sections:Q,renderers:he}}function Ii(){const{id:a}=Et(),o=At(),{data:i,index:t}=Mt(),n=Rt(a),{patchBuild:l}=Ut(),[c,I]=u.useState(()=>n?la(n.id):{config:jn(null),isOverride:!1}),x=c.config,[w,j]=u.useState({steps:[],shop:[]}),[r,h]=u.useState(null),[m,O]=u.useState(null),[xe,U]=u.useState(!1),[B,ee]=u.useState(!1),[Q,he]=u.useState(!1),[_,de]=u.useState(""),[le,ge]=u.useState(!0),[pe,ae]=u.useState(!1),[A,X]=u.useState(null),[je,H]=u.useState(!1),[ne,S]=u.useState(!1),[Y,L]=u.useState(null),[K,F]=u.useState(()=>new Set),[ce,d]=u.useState(0),v=Bn("(max-width: 720px)"),f=Bn("(min-width: 1180px)"),k=Bn("print")||je||ne,[g,P]=u.useState(!1),[y,E]=u.useState(!1),[N,M]=u.useState(33),[b,W]=u.useState(30),V=u.useMemo(()=>new Date().toISOString(),[a]),Ie=u.useRef(null),Le=u.useRef(null),Ke=u.useRef(null),be=u.useRef(null),We=u.useRef(null),Ce=u.useRef(null),Je=u.useRef(null),ze=u.useRef([]),we=u.useRef(null),Pe=u.useRef(()=>{}),De=u.useRef(()=>{}),Se=u.useRef(33);Se.current=N,u.useEffect(()=>{if(!r)return;const s=window.setTimeout(()=>h(null),3200);return()=>window.clearTimeout(s)},[r]),u.useEffect(()=>{if(!m)return;const s=window.setTimeout(()=>O(null),12e3);return()=>window.clearTimeout(s)},[m]),u.useEffect(()=>{if(!g)return;const s=p=>{p.key==="Escape"&&P(!1)};return document.addEventListener("keydown",s),()=>document.removeEventListener("keydown",s)},[g]),u.useEffect(()=>{if(!y)return;const s=C=>{C.key==="Escape"&&E(!1)},p=C=>{Je.current&&!Je.current.contains(C.target)&&E(!1)};return document.addEventListener("keydown",s),document.addEventListener("pointerdown",p),()=>{document.removeEventListener("keydown",s),document.removeEventListener("pointerdown",p)}},[y]),u.useEffect(()=>{v||E(!1)},[v]),u.useEffect(()=>{const s=()=>{try{ts.flushSync(()=>H(!0))}catch{H(!0)}},p=()=>H(!1);return window.addEventListener("beforeprint",s),window.addEventListener("afterprint",p),()=>{window.removeEventListener("beforeprint",s),window.removeEventListener("afterprint",p)}},[]),u.useEffect(()=>{if(!n)return;const s=document.title,p=()=>{document.title=n.name||"Untitled build"};return p(),window.addEventListener("beforeprint",p),()=>{window.removeEventListener("beforeprint",p),document.title=s}},[n==null?void 0:n.name]),u.useEffect(()=>{const s="pb-print-page-style";let p=document.getElementById(s);return p||(p=document.createElement("style"),p.id=s,document.head.appendChild(p)),p.textContent=`@page { size: ${x.pageSize==="letter"?"letter":"A4"} portrait; margin: 0; }`,()=>{const C=document.getElementById(s);C&&C.remove()}},[x.pageSize]);const te=u.useMemo(()=>{try{return Lt(pa(),n,i)}catch{return pa()}},[n,i]),ue=u.useMemo(()=>Ot(te,i,t),[te,i,t]),fe=u.useMemo(()=>Oa(ue),[ue]),se=u.useMemo(()=>n?Ft(n,i,t):null,[n,i,t]),ye=u.useMemo(()=>se?Dt(se):null,[se]),ve=u.useMemo(()=>n?Ht(n,i,t):[],[n,i,t]),Te=u.useMemo(()=>bi(ve),[ve]),Be=u.useMemo(()=>n?Gt(n,i,t):null,[n,i,t]),$=u.useMemo(()=>{if(!n||!x.sections.includes("numbers"))return null;try{return ws(n,i,t,te,"playbook")}catch{return null}},[n,i,t,x.sections,te]);u.useEffect(()=>{if(!n)return;I(la(n.id));const s=di(n.id);X(s),F(new Set),U(!1),O(null),L(null),P(!1),E(!1),we.current=null},[n==null?void 0:n.id]),u.useEffect(()=>{if(!n||!ye)return;const s=qt(ye),p=_t(n.id,s);j(p)},[n==null?void 0:n.id,ye]),u.useEffect(()=>{Pe.current=s=>{n&&j(ra(n.id,"steps",s))},De.current=s=>{n&&j(ra(n.id,"shop",s))}},[n==null?void 0:n.id]);const R=u.useMemo(()=>n&&se?Kt(n,i,se.origin):{record:null,isShared:!1,isEdited:!1,approved:!1,badgeLabel:null},[n,i,se]),Z=u.useMemo(()=>se?Fa(se.origin):[],[se]).length>0,He=u.useMemo(()=>{if(!n)return!1;const s=Da(n.notes);return s.localParagraphs.length>0||s.optimizerLines.length>0},[n]),T=u.useMemo(()=>Wt(x,{hasBuildNotes:He,hasPilotNotes:Z,isOverride:c.isOverride}),[x,He,Z,c.isOverride]),$e=T.sections,Ee=u.useMemo(()=>!se||!ye?{phases:[],doneSteps:0,totalSteps:0,doneShop:0,totalShop:0,doneTotal:0,totalTotal:0,pct:0}:Jt(se,ye,w),[se,ye,w]),Ge=u.useMemo(()=>se&&ye?Vt(ye,se,w):null,[se,ye,w]),qe=u.useMemo(()=>n?Yt((A==null?void 0:A.meta)??null,n,T):!1,[A,n,T]),an=u.useCallback(s=>{n&&(l(n.id,{notes:s},{coalesceKey:`notes:${n.id}`}),h("Build notes saved."))},[n,l]),tn=u.useCallback(s=>{const p=document.getElementById(`pb-section-${s}`);if(p){p.scrollIntoView({behavior:"smooth",block:"start"});return}const C=ze.current.find(G=>G.sectionId===s&&G.pageInSection===1)??ze.current.find(G=>G.sectionId===s);C&&L(C.key)},[]),Wa=u.useCallback(()=>{if(!Ge)return;const s=document.getElementById(Ge.domId);if(s){s.scrollIntoView({behavior:"smooth",block:"center"}),s instanceof HTMLElement&&s.focus({preventScroll:!0});return}const p=Ge.kind==="step"?"route":"shopping",C=ze.current.find(G=>G.sectionId===p);C?(we.current={domId:Ge.domId,sectionId:p},L(C.key)):h("The next unchecked item is in a hidden section; enable Acquisition route or Shopping list to see it.")},[Ge]),ie=u.useMemo(()=>{if(!n||!se||!ye||!Be)return null;const p=(oe=>{const Me={build:n,config:oe,data:i,index:t,guide:se,keyIndex:ye,sources:Be,issues:ve,groupedIssues:Te,simResult:$,simOptions:te,simResolved:ue,simSummary:fe,shared:R,progress:w,progressSummary:Ee,snapshotMeta:(A==null?void 0:A.meta)??null,generatedAt:V,onToggleStep:Pe.current,onToggleShop:De.current,onSaveNotes:an,onJumpToSection:tn},rn=En(Me),yn=In(oe),kn=Cn(rn.sections.map(vn=>vn.input),yn);return{built:rn,plan:kn,cfg:oe}})(T),C=wn(T,"compact"),G=wn(T,"full"),J=Cn(En({build:n,config:C,data:i,index:t,guide:se,keyIndex:ye,sources:Be,issues:ve,groupedIssues:Te,simResult:$,simOptions:te,simResolved:ue,simSummary:fe,shared:R,progress:w,progressSummary:Ee,snapshotMeta:(A==null?void 0:A.meta)??null,generatedAt:V,onToggleStep:Pe.current,onToggleShop:De.current,onSaveNotes:an,onJumpToSection:tn}).sections.map(oe=>oe.input),In(C)),me=Cn(En({build:n,config:G,data:i,index:t,guide:se,keyIndex:ye,sources:Be,issues:ve,groupedIssues:Te,simResult:$,simOptions:te,simResolved:ue,simSummary:fe,shared:R,progress:w,progressSummary:Ee,snapshotMeta:(A==null?void 0:A.meta)??null,generatedAt:V,onToggleStep:Pe.current,onToggleShop:De.current,onSaveNotes:an,onJumpToSection:tn}).sections.map(oe=>oe.input),In(G)),Ze=new Map(p.built.sections.map(oe=>[oe.input.sectionId,oe])),gt=new Map(p.plan.toc.map(oe=>[oe.sectionId,oe.pageCount])),ut={toc:p.plan.toc,totalPages:p.plan.pages.length,snapshotMeta:(A==null?void 0:A.meta)??null,generatedAt:V};return{pages:p.plan.pages.map(oe=>{const Me=Ze.get(oe.sectionId),rn=gt.get(oe.sectionId)??1,yn=Es((Me==null?void 0:Me.input.tocLabel)??oe.sectionId,oe.pageInSection,rn),kn=(Me==null?void 0:Me.kind)??oe.kind,vn=oe.blocks.map(en=>{const aa=p.built.renderers.get(en.blockId),ft=`${en.blockId}-${en.rowStart??"x"}-${en.rowEnd??"x"}`;return e.jsx(u.Fragment,{children:aa?aa(en,ut):null},ft)});return{key:oe.key,sectionId:oe.sectionId,kind:kn,extraClass:(Me==null?void 0:Me.extraClass)??"",label:yn,pageInSection:oe.pageInSection,continued:oe.continued,blocks:vn}}),toc:p.plan.toc,pageCount:p.plan.pages.length,compactCount:J.pages.length,fullCount:me.pages.length}},[n,T,i,t,se,ye,Be,ve,Te,$,te,ue,fe,R,w,Ee,A==null?void 0:A.meta,V,an,tn]);u.useEffect(()=>{ze.current=((ie==null?void 0:ie.pages)??[]).map(s=>({key:s.key,sectionId:s.sectionId,pageInSection:s.pageInSection}))},[ie]);const xn=u.useCallback(()=>{const s=Ce.current;if(!s)return;const p=Ie.current,C=p?getComputedStyle(p).getPropertyValue("--pb-workspace-h"):"",G=Number.parseFloat(C),J=Number.isFinite(G)?G:34,me=s.getBoundingClientRect().top+window.scrollY-(J+Se.current);window.scrollTo({top:Math.max(0,me),behavior:"auto"})},[]);u.useEffect(()=>{Y&&xn()},[Y,xn]),u.useEffect(()=>{const s=Le.current;if(!s)return;const p=()=>{const G=Math.round(s.getBoundingClientRect().height);G>0&&M(J=>J===G?J:G)};p();let C=null;return typeof ResizeObserver<"u"&&(C=new ResizeObserver(p),C.observe(s)),window.addEventListener("resize",p),()=>{C==null||C.disconnect(),window.removeEventListener("resize",p)}},[n==null?void 0:n.id,!!A,qe,f]),u.useEffect(()=>{const s=We.current;if(!s)return;const p=()=>{const G=Math.round(s.getBoundingClientRect().height);G>0&&W(J=>J===G?J:G)};p();let C=null;return typeof ResizeObserver<"u"&&(C=new ResizeObserver(p),C.observe(s)),window.addEventListener("resize",p),()=>{C==null||C.disconnect(),window.removeEventListener("resize",p)}},[n==null?void 0:n.id,ie==null?void 0:ie.pageCount,f,x.preset,x.pageSize]),u.useEffect(()=>{const s=we.current;if(!s||k)return;const p=document.getElementById(s.domId);if(p){we.current=null,window.requestAnimationFrame(()=>{p.scrollIntoView({behavior:"smooth",block:"center"}),p instanceof HTMLElement&&p.focus({preventScroll:!0})});return}const C=(ie==null?void 0:ie.pages)??[],G=Math.max(0,C.findIndex(me=>me.key===Y)),J=C.find((me,Ze)=>Ze>G&&me.sectionId===s.sectionId);J&&J.key!==Y?L(J.key):we.current=null},[Y,ie,k]);const Fn=u.useCallback(s=>{if(!n)return;const p=jn(s,T);I({config:p,isOverride:!0}),da(n.id,p)},[n,T]),Ne=u.useCallback(s=>{const p=typeof s=="function"?s(T):{...T,...s};Fn(p)},[T,Fn]),Ja=s=>{const p=$e.includes(s)?$e.filter(C=>C!==s):[...$e,s];Ne(C=>({...C,sections:ja(p,C.sections)}))},Dn=(s,p)=>{const C=$e.indexOf(s),G=C+p;if(C<0||G<0||G>=$e.length)return;const J=[...$e];[J[C],J[G]]=[J[G],J[C]],Ne(me=>({...me,sections:ja(J,me.sections)}))},sn=s=>{Ne(p=>wn(p,s))},Hn=()=>{if(!n)return;const s=cs();I({config:s,isOverride:!1}),da(n.id,null),h("Using the global default for this build.")},_e=u.useCallback(s=>{if(!n)return null;const p=Pa(n),C=jn(Pa(T),T),J={meta:ca({build:p,config:C,data:i,simOptions:te,resolvedSim:ue,simSummary:{label:fe.label,detail:fe.detail},source:s}),build:p,config:C};return X(J),ci(n.id,J),d(me=>me+1),J},[n,T,i,te,ue,fe]),Gn=()=>{A&&(_e(A.meta.source),h("Snapshot refreshed from the current build."))},Va=()=>{if(!n)return;const s=w;rs(n.id),j({steps:[],shop:[]}),O(s),U(!1),h("All check-offs reset.")},qn=()=>{!n||!m||(ds(n.id,m),j(m),O(null),h("Check-offs restored."))},gn=(s,p)=>n?hs(n,i,t,ve,{config:T,matchSelection:s,guide:se,simResult:$,simOptions:te,progress:w,snapshotMeta:p}):"",Ya=async()=>{if(!n)return;const s=_e("markdown");await new Promise(p=>setTimeout(p,0)),de(gn(le,(s==null?void 0:s.meta)??null)),ae(!1),he(!0)},un=s=>n?ca({build:n,config:T,data:i,simOptions:te,resolvedSim:ue,simSummary:{label:fe.label,detail:fe.detail},source:s}):null,Xa=()=>{if(!n)return;_e("markdown");const s=gn(le,un("markdown"));bs(n,s),h("Markdown downloaded (.playbook.md).")},Qa=async()=>{var p;if(!n)return;const s=_e("html");S(!0);try{await Ta();const C=((p=be.current)==null?void 0:p.querySelector(".plan-sheet-wrap"))??be.current,G=C?C.outerHTML:"",J=Ls({title:`${n.name||"Siralim Atlas build"} — Playbook`,bodyHtml:G,css:`${ri}
${pi}`,pageSize:T.pageSize,margins:T.margins,colorMode:T.colorMode,printTicks:T.detail.printTicks,capturedAt:(s==null?void 0:s.meta.capturedAt)??null,buildUpdatedAt:n.updatedAt});xs(n,J),h("Standalone Playbook HTML downloaded (.playbook.html).")}finally{S(!1)}},Za=()=>{if(!n)return;_e("json");const s=wa(n,i);Na(s),h("Build JSON downloaded (.atlas.json).")},et=()=>{if(!n)return;const s=_e("json"),p=wa(n,i);Na(p,{includeConfig:!0,config:T,snapshotMeta:(s==null?void 0:s.meta)??un("json")}),h("Playbook bundle downloaded (.playbook.json).")},nt=s=>{if(s==="markdown"){Xa(),ae(!1);return}if(s==="html"){ae(!1),Qa();return}if(s==="build-json"){Za(),ae(!1);return}et(),ae(!1)},_n=async()=>{n&&(_e("print"),H(!0),await Ta(),window.print(),window.setTimeout(()=>H(!1),250))},Kn=async()=>{n&&(_e("share"),E(!1),ae(!1),ee(!0))};if(!n||!se||!ye||!Be||!ie)return e.jsx("div",{className:"playbook-page pb-missing",children:e.jsx("div",{className:"pb-missing-wrap",children:e.jsx(ma,{icon:e.jsx(mn,{size:20}),title:"Build not found",line:"This build isn’t in Saved builds. It may have been removed, or saved on another device.",embers:!1,actions:e.jsxs(Ha,{to:"/",className:"btn btn-primary",children:[e.jsx(Is,{size:15,"aria-hidden":"true"})," Back to builds"]})})})});se.origin;const re=ie.pageCount,Ve=ie.pages,Wn=Y?Ve.findIndex(s=>s.key===Y):0,Ae=Wn>=0?Wn:0,Qe=Ve[Ae]??null,at=k?Ve.map((s,p)=>({pg:s,pi:p})):Qe?[{pg:Qe,pi:Ae}]:[],on=s=>{const p=Math.max(0,Math.min(Ve.length-1,s)),C=Ve[p];C&&L(C.key)},ln=new Set($e),tt=s=>{var p,C;return s==="summary"||s==="overview"?!ln.has("summary")&&!ln.has("overview")?0:((p=ie.toc.find(G=>G.sectionId==="cover"))==null?void 0:p.pageCount)??0:((C=ie.toc.find(G=>G.sectionId===s))==null?void 0:C.pageCount)??0},fn=T.detail.sources,st=[...$e.map(s=>ha.find(p=>p.id===s)).filter(s=>!!s),...ha.filter(s=>!ln.has(s.id))],it=["playbook-page",T.pageSize==="letter"?"pb-letter":"pb-a4",T.margins==="narrow"?"pb-narrow":"pb-margins-standard",T.colorMode==="ink"?"pb-ink":"pb-color",T.detail.printTicks?"is-print-ticks":""].filter(Boolean).join(" "),ot={"--pb-paper-w":T.pageSize==="letter"?"8.5in":"210mm","--pb-paper-h":T.pageSize==="letter"?"11in":"297mm","--pb-pad-x":T.margins==="narrow"?"9mm":"12mm","--pb-pad-y":T.margins==="narrow"?"9mm":"12mm","--pb-toolbar-h":`${N}px`,"--pb-pager-h":`${b}px`},pn=T.pageSize==="letter"?"Letter":"A4",Jn=()=>{var s;if(E(!1),f){(s=Ke.current)==null||s.scrollTo({top:0,behavior:"smooth"});return}P(!0)},lt=s=>{const p=Ve[s];E(!1),P(!1),p&&(on(s),p.key===Y&&window.requestAnimationFrame(()=>xn()))},Vn=e.jsxs("section",{className:"pb-options-progress","aria-label":"Checklist progress",children:[e.jsxs("div",{className:"pb-progress-overall","aria-label":`Overall progress ${Ee.pct}%`,children:[e.jsx("span",{className:"pb-progress-track","aria-hidden":"true",children:e.jsx("span",{className:"pb-progress-fill",style:{width:`${Ee.pct}%`}})}),e.jsxs("span",{className:"pb-progress-pct",children:[Ee.pct,"%"]})]}),e.jsxs("div",{className:"pb-progress-counts",children:[e.jsxs("span",{children:[e.jsx("strong",{children:Ee.doneSteps}),"/",Ee.totalSteps," steps"]}),e.jsxs("span",{children:[e.jsx("strong",{children:Ee.doneShop}),"/",Ee.totalShop," shopping"]})]}),e.jsxs("div",{className:"pb-progress-actions",children:[e.jsxs("button",{type:"button",className:"btn btn-sm pb-next-btn",onClick:Wa,disabled:!Ge,"aria-label":Ge?`Next unchecked — ${Ge.label}`:"Next unchecked — all checklist items are checked",children:[e.jsx(Cs,{size:12,"aria-hidden":"true"})," Next unchecked"]}),xe?e.jsxs("div",{className:"pb-reset-confirm",children:[e.jsx("span",{children:"Reset check-offs?"}),e.jsx("button",{type:"button",className:"btn btn-sm btn-danger",onClick:Va,children:"Reset"}),e.jsx("button",{type:"button",className:"btn btn-sm btn-ghost",onClick:()=>U(!1),children:"Cancel"})]}):e.jsxs("button",{type:"button",className:"btn btn-sm btn-ghost",onClick:()=>U(!0),disabled:w.steps.length===0&&w.shop.length===0,children:[e.jsx(An,{size:12,"aria-hidden":"true"})," Reset"]})]}),m&&e.jsx("button",{type:"button",className:"btn btn-sm pb-undo-btn",onClick:qn,children:"Undo reset"})]}),Yn=e.jsxs("details",{className:"pb-opt-group",children:[e.jsxs("summary",{className:"pb-opt-summary",children:[e.jsx("span",{className:"pb-opt-label",children:"Paper & print"}),e.jsxs("span",{className:"pb-opt-summary-meta",children:[pn," · ",T.margins==="narrow"?"9 mm":"12 mm"]}),e.jsx(Ye,{size:12,className:"pb-opt-chevron","aria-hidden":"true"})]}),e.jsxs("div",{className:"pb-opt-body",children:[e.jsxs("div",{className:"pb-opt-row",children:[e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Page size"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:T.pageSize,onChange:s=>Ne({pageSize:s.target.value}),"aria-label":"Page size",children:[e.jsx("option",{value:"a4",children:"A4 (210 × 297 mm)"}),e.jsx("option",{value:"letter",children:"US Letter (8.5 × 11 in)"})]})]}),e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Margins"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:T.margins,onChange:s=>Ne({margins:s.target.value}),"aria-label":"Page margins",children:[e.jsx("option",{value:"standard",children:"Standard · 12 mm"}),e.jsx("option",{value:"narrow",children:"Narrow · 9 mm"})]})]})]}),e.jsxs("div",{className:"pb-opt-row",children:[e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Style"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:T.colorMode,onChange:s=>Ne({colorMode:s.target.value}),"aria-label":"Print colour style",children:[e.jsx("option",{value:"color",children:"Colour paper"}),e.jsx("option",{value:"ink",children:"Ink-friendly"})]})]}),e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Assumptions"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:T.assumptions,onChange:s=>Ne({assumptions:s.target.value}),"aria-label":"Assumption depth",children:[e.jsx("option",{value:"summary",children:"Summary"}),e.jsx("option",{value:"full",children:"Full appendix"}),e.jsx("option",{value:"none",children:"None"})]})]})]}),e.jsxs("label",{className:"pb-opt-check",children:[e.jsx("input",{type:"checkbox",checked:T.detail.printTicks,onChange:s=>Ne(p=>({...p,detail:{...p.detail,printTicks:s.target.checked}}))}),e.jsx("span",{children:"Print current ticks"}),e.jsx("span",{className:"sr-only",children:" — printed boxes stay blank by default; enable to print current ticks."})]}),e.jsxs("label",{className:"pb-opt-check",children:[e.jsx("input",{type:"checkbox",checked:T.hideCompleted,onChange:s=>Ne({hideCompleted:s.target.checked})}),e.jsx("span",{children:"Hide completed rows"})]})]})]}),Xn=e.jsxs("details",{className:"pb-opt-group",children:[e.jsxs("summary",{className:"pb-opt-summary",children:[e.jsx("span",{className:"pb-opt-label",children:"Detail levels"}),e.jsxs("span",{className:"pb-opt-summary-meta",children:[T.detail.slots==="compact"?"Compact slots":"Full slots"," · ",T.detail.sources==="off"?"No sources":T.detail.sources==="index"?"Index (capped)":"Full sources"]}),e.jsx(Ye,{size:12,className:"pb-opt-chevron","aria-hidden":"true"})]}),e.jsxs("div",{className:"pb-opt-body",children:[e.jsxs("div",{className:"pb-opt-row",children:[e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Slots"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:T.detail.slots,onChange:s=>Ne(p=>({...p,detail:{...p.detail,slots:s.target.value}})),"aria-label":"Slot detail",children:[e.jsx("option",{value:"compact",children:"Compact cards"}),e.jsx("option",{value:"full",children:"Full slot pages"})]})]}),e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Sources"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:T.detail.sources,onChange:s=>Ne(p=>({...p,detail:{...p.detail,sources:s.target.value}})),"aria-label":"Sources mode",children:[e.jsx("option",{value:"off",children:"Off"}),e.jsx("option",{value:"index",children:"Index (citation numbers)"}),e.jsx("option",{value:"full",children:"Full claim cards"})]})]})]}),e.jsxs("div",{className:"pb-opt-row",children:[e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Coverage"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:T.detail.coverage,onChange:s=>Ne(p=>({...p,detail:{...p.detail,coverage:s.target.value}})),"aria-label":"Coverage detail",children:[e.jsx("option",{value:"brief",children:"Brief"}),e.jsx("option",{value:"full",children:"Full"})]})]}),e.jsxs("label",{className:"pb-opt-check pb-opt-check-inline",children:[e.jsx("input",{type:"checkbox",checked:T.detail.turnLog,onChange:s=>Ne(p=>({...p,detail:{...p.detail,turnLog:s.target.checked}}))}),e.jsx("span",{children:"Turn log appendix"})]})]})]})]}),Qn=e.jsxs("details",{className:"pb-opt-group pb-sections-group",children:[e.jsxs("summary",{className:"pb-opt-summary",children:[e.jsx("span",{className:"pb-opt-label",children:"Sections & order"}),e.jsxs("span",{className:"pb-opt-summary-meta",children:[$e.length," on · ",re,"p"]}),e.jsx(Ye,{size:12,className:"pb-opt-chevron","aria-hidden":"true"})]}),e.jsxs("div",{className:"pb-opt-body",children:[e.jsx("div",{className:"pb-options-list",role:"group","aria-label":"Sections to include",children:st.map(s=>{const p=ln.has(s.id),C=tt(s.id),G=p&&C===0,J=s.id==="commentary"&&!Z,me=$e.indexOf(s.id),Ze=J?"No author commentary on this build.":s.hint;return e.jsxs("div",{className:`pb-option${p?" is-on":""}${J?" is-unavailable":""}`,children:[e.jsx("input",{id:`pb-sec-${s.id}`,type:"checkbox",checked:p,disabled:J,"aria-label":`Include ${s.label}`,"aria-describedby":`pb-sec-hint-${s.id}`,onChange:()=>Ja(s.id)}),e.jsx("label",{className:"pb-option-text",htmlFor:`pb-sec-${s.id}`,children:e.jsx("strong",{children:s.label})}),e.jsx("span",{id:`pb-sec-hint-${s.id}`,className:"sr-only",children:Ze}),p&&!J&&e.jsxs("span",{className:"pb-option-order",children:[e.jsx("button",{type:"button",className:"pb-order-btn","aria-label":`Move ${s.label} up`,disabled:me<=0,onClick:()=>Dn(s.id,-1),children:e.jsx(Xt,{size:11,"aria-hidden":"true"})}),e.jsx("button",{type:"button",className:"pb-order-btn","aria-label":`Move ${s.label} down`,disabled:me<0||me>=$e.length-1,onClick:()=>Dn(s.id,1),children:e.jsx(Qt,{size:11,"aria-hidden":"true"})})]}),J?e.jsx("span",{className:"pb-option-pages is-empty",children:"off"}):p?e.jsx("span",{className:`pb-option-pages${G?" is-empty":""}`,children:G?s.id==="sources"&&fn==="off"?"off":"empty":`${C}p`}):null]},s.id)})}),e.jsxs("p",{className:"pb-opt-hint",children:["Sources: ",fn==="off"?"off":fn==="index"?"citation index (capped)":"full claim cards","."]})]})]}),Zn=e.jsxs("details",{className:"pb-opt-group",children:[e.jsxs("summary",{className:"pb-opt-summary",children:[e.jsx("span",{className:"pb-opt-label",children:"Defaults"}),e.jsx("span",{className:"pb-opt-summary-meta",children:c.isOverride?"Build override":"Global default"}),e.jsx(Ye,{size:12,className:"pb-opt-chevron","aria-hidden":"true"})]}),e.jsx("div",{className:"pb-opt-body",children:e.jsxs("div",{className:"pb-options-actions",children:[e.jsxs("button",{type:"button",className:"btn btn-sm",onClick:Hn,disabled:!c.isOverride,"aria-label":"Clear override — clear this build’s override and use the global default",children:[e.jsx(An,{size:13,"aria-hidden":"true"})," Clear override"]}),e.jsx("span",{className:"pb-options-state",children:c.isOverride?"Build override active.":"Follows Settings › Playbook."})]})})]}),ea=e.jsxs("div",{className:"pb-rail-head-meta",children:[c.isOverride?e.jsxs("span",{className:"pb-override-chip","data-testid":"pb-override-chip",children:["Build override",e.jsx("button",{type:"button",className:"pb-override-clear",onClick:Hn,"aria-label":"Clear build override and use the global default",children:"Clear"})]}):e.jsx("span",{className:"pb-default-chip",children:"Global default"}),e.jsxs("button",{type:"button",className:"pb-settings-link",onClick:()=>o("/settings?section=playbook"),"data-testid":"pb-settings-link",children:["Settings › Playbook ",e.jsx(La,{size:11,"aria-hidden":"true"})]})]}),pt=e.jsxs("div",{className:"pb-rail-head",children:[e.jsxs("div",{className:"pb-rail-head-top",children:[e.jsx("span",{className:"pb-options-eyebrow",children:"Sheet options"}),e.jsxs("span",{className:"pb-options-size","data-testid":"pb-page-count",children:[re," ",pn," page",re===1?"":"s"]})]}),ea]}),rt=e.jsxs("section",{className:"pb-sheet-presets","aria-label":"Playbook preset","data-testid":"pb-sheet-presets",children:[e.jsxs("div",{className:"pb-sheet-presets-head",children:[e.jsx("span",{className:"pb-opt-label",children:"Preset"}),e.jsx("span",{className:"pb-opt-summary-meta",children:T.preset==="compact"?"Field guide":"Complete reference"})]}),e.jsxs("div",{className:"pb-preset-chips pb-preset-chips-sheet","data-preset":T.preset,role:"group","aria-label":"Playbook preset",children:[e.jsx("span",{className:"pb-preset-glider","aria-hidden":"true"}),e.jsxs("button",{type:"button",className:`pb-preset-chip${T.preset==="compact"?" is-active":""}`,"aria-pressed":T.preset==="compact",onClick:()=>sn("compact"),"data-testid":"pb-sheet-preset-compact",children:["Compact · ",ie.compactCount,e.jsxs("span",{className:"pb-preset-pages",children:[" page",ie.compactCount===1?"":"s"]})]}),e.jsxs("button",{type:"button",className:`pb-preset-chip${T.preset==="full"?" is-active":""}`,"aria-pressed":T.preset==="full",onClick:()=>sn("full"),"data-testid":"pb-sheet-preset-full",children:["Full · ",ie.fullCount,e.jsxs("span",{className:"pb-preset-pages",children:[" page",ie.fullCount===1?"":"s"]})]})]})]}),dt=e.jsxs("section",{className:"pb-jump-group","aria-label":"Jump to section","data-testid":"pb-jump-group",children:[e.jsxs("div",{className:"pb-jump-head",children:[e.jsx("span",{className:"pb-opt-label",children:"Jump to section"}),e.jsxs("span",{className:"pb-jump-meta",children:["Page ",Ae+1," / ",re]})]}),e.jsx("div",{className:"pb-jump-list","data-testid":"pb-jump-list",children:ie.toc.map(s=>{const p=Math.max(0,Math.min(re-1,s.page-1)),C=p===Ae;return e.jsxs("button",{type:"button",className:`pb-jump-item${C?" is-active":""}`,"aria-current":C?"page":void 0,onClick:()=>lt(p),"data-testid":"pb-jump-item",children:[e.jsx("span",{className:"pb-jump-label",children:s.label}),e.jsxs("span",{className:"pb-jump-page",children:["p. ",s.page]})]},`${s.sectionId}-${s.page}`)})})]}),na=e.jsx("p",{className:"pb-options-note",children:"Live preview · check-offs stay on this device."}),ct=e.jsxs("aside",{className:"pb-rail",id:"pb-options-rail","aria-label":"Playbook sheet options",ref:Ke,children:[e.jsxs("div",{className:"pb-rail-pinned",children:[pt,Vn]}),Yn,Xn,Qn,Zn,na]}),mt=e.jsx("div",{className:"pb-inline-options",children:e.jsxs("button",{type:"button",className:"pb-inline-options-summary","aria-expanded":g,"aria-haspopup":"dialog",onClick:()=>P(!0),"data-testid":"pb-inline-options-toggle",children:[e.jsxs("span",{className:"pb-inline-options-title",children:[e.jsx(dn,{size:13,"aria-hidden":"true"})," Options"]}),e.jsxs("span",{className:"pb-inline-options-meta",children:[$e.length," on · ",re," page",re===1?"":"s"]}),e.jsx(Ye,{size:13,className:"pb-inline-options-chevron","aria-hidden":"true"})]})}),ht=!f&&g?e.jsx("div",{className:"pb-options-sheet-layer",role:"presentation",onPointerDown:s=>{s.target===s.currentTarget&&P(!1)},children:e.jsxs("section",{className:"pb-options-sheet",role:"dialog","aria-modal":"true","aria-label":"Playbook sheet options","data-testid":"pb-options-sheet",children:[e.jsxs("header",{className:"pb-options-sheet-head",children:[e.jsxs("span",{className:"pb-options-sheet-title",children:[e.jsx(dn,{size:13,"aria-hidden":"true"})," Sheet options"]}),e.jsxs("span",{className:"pb-options-size","data-testid":"pb-page-count",children:[re," ",pn," page",re===1?"":"s"]}),e.jsx("button",{type:"button",className:"btn btn-sm btn-ghost pb-options-sheet-close",onClick:()=>P(!1),"aria-label":"Close options",children:e.jsx(ms,{size:16,"aria-hidden":"true"})})]}),e.jsxs("div",{className:"pb-options-sheet-body",children:[e.jsx("div",{className:"pb-rail-head pb-rail-head-sheet",children:ea}),rt,dt,Vn,Yn,Xn,Qn,Zn,na]})]})}):null,bt=e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary pb-print-btn",onClick:()=>void _n(),disabled:re===0,"aria-label":`Print / Save PDF — Print ${re} page${re===1?"":"s"} (${pn})`,children:[e.jsx(Ia,{size:14,"aria-hidden":"true"})," ",e.jsx("span",{className:"pb-print-label",children:"Print / Save PDF"})]}),xt=e.jsxs("div",{className:"pb-toolbar-actions pb-toolbar-actions-mobile",children:[e.jsxs("button",{type:"button",className:"btn btn-sm pb-mobile-options-btn","aria-haspopup":"dialog","aria-expanded":g,onClick:Jn,"data-testid":"pb-inline-options-toggle",children:[e.jsx(dn,{size:15,"aria-hidden":"true"})," ",e.jsx("span",{children:"Options"})]}),e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary pb-print-btn",onClick:()=>void _n(),disabled:re===0,"aria-label":"Print / Save PDF",children:[e.jsx(Ia,{size:15,"aria-hidden":"true"})," ",e.jsx("span",{children:"Print / PDF"})]}),e.jsxs("div",{className:"pb-overflow",ref:Je,children:[e.jsxs("button",{type:"button",className:`btn btn-sm pb-overflow-toggle${y?" is-open":""}`,"aria-haspopup":"menu","aria-expanded":y,"aria-controls":"pb-mobile-actions-menu",onClick:()=>E(s=>!s),"data-testid":"pb-mobile-menu-toggle",children:[e.jsx(Zt,{size:16,"aria-hidden":"true"})," ",e.jsx("span",{children:"More"})]}),y&&e.jsxs("div",{className:"pb-overflow-menu",id:"pb-mobile-actions-menu",role:"menu","aria-label":"Playbook actions","data-testid":"pb-mobile-menu",children:[e.jsxs("button",{type:"button",role:"menuitem",className:"pb-overflow-item",onClick:()=>{E(!1),Kn()},children:[e.jsx(ba,{size:15,"aria-hidden":"true"}),e.jsxs("span",{className:"pb-overflow-item-text",children:[e.jsx("strong",{children:"Share"}),e.jsx("em",{children:"Copy link or share code"})]})]}),e.jsxs("button",{type:"button",role:"menuitem",className:"pb-overflow-item","aria-haspopup":"dialog",onClick:()=>{E(!1),ae(!0)},children:[e.jsx(Nn,{size:15,"aria-hidden":"true"}),e.jsxs("span",{className:"pb-overflow-item-text",children:[e.jsx("strong",{children:"Export"}),e.jsx("em",{children:"HTML, Markdown, JSON"})]})]}),e.jsx("div",{className:"pb-overflow-sep",role:"separator"}),e.jsxs("div",{className:`pb-overflow-snapshot${qe?" is-stale":""}`,"data-testid":"pb-mobile-snapshot",children:[e.jsx("span",{className:"pb-snapshot-dot","aria-hidden":"true"}),e.jsx("span",{className:"pb-overflow-snapshot-text",children:A?e.jsxs(e.Fragment,{children:[e.jsx("strong",{children:xa(A.meta,qe)}),e.jsx("em",{children:qe?"Build or output changed since capture.":`Source: ${zn(A.meta.source)} · frozen for print and export.`})]}):e.jsxs(e.Fragment,{children:[e.jsx("strong",{children:"No snapshot yet"}),e.jsx("em",{children:"Captured on print, share or export."})]})}),qe&&e.jsxs("button",{type:"button",className:"btn btn-sm pb-refresh-snapshot",onClick:Gn,children:[e.jsx(ga,{size:13,"aria-hidden":"true"})," Refresh from build"]})]})]})]})]});return e.jsxs("div",{ref:Ie,className:it,style:ot,children:[e.jsx($s,{build:n,extra:e.jsxs("span",{className:"pb-updated-chip pb-toolbar-updated",children:["Updated ",Ga(n.updatedAt),e.jsxs("span",{className:"sr-only",children:[" (build updated ",Xe(n.updatedAt),")"]})]})}),e.jsx("header",{className:"pb-toolbar",ref:Le,children:e.jsxs("div",{className:"pb-toolbar-inner",children:[!v&&e.jsxs("div",{className:"pb-preset-chips","data-preset":T.preset,role:"group","aria-label":"Playbook preset",children:[e.jsx("span",{className:"pb-preset-glider","aria-hidden":"true"}),e.jsxs("button",{type:"button",className:`pb-preset-chip${T.preset==="compact"?" is-active":""}`,"aria-pressed":T.preset==="compact",onClick:()=>sn("compact"),"data-testid":"pb-preset-compact",children:["Compact · ",ie.compactCount,e.jsxs("span",{className:"pb-preset-pages",children:[" page",ie.compactCount===1?"":"s"]}),e.jsxs("span",{className:"sr-only",children:[" — ",hn.compact.hint]})]}),e.jsxs("button",{type:"button",className:`pb-preset-chip${T.preset==="full"?" is-active":""}`,"aria-pressed":T.preset==="full",onClick:()=>sn("full"),"data-testid":"pb-preset-full",children:["Full · ",ie.fullCount,e.jsxs("span",{className:"pb-preset-pages",children:[" page",ie.fullCount===1?"":"s"]}),e.jsxs("span",{className:"sr-only",children:[" — ",hn.full.hint]})]})]}),v?xt:e.jsxs("div",{className:"pb-toolbar-actions",children:[e.jsx("span",{className:`pb-snapshot-chip${qe?" is-stale":""}`,"data-testid":"pb-snapshot-chip",children:e.jsxs(es,{variant:"dialog",placement:"bottom",plain:!0,triggerClassName:"pb-snapshot-trigger",className:"pb-snapshot-tip",label:A?`Snapshot captured ${ua(A.meta.capturedAt)} · ${zn(A.meta.source)}`:"Snapshot is captured on print, share or export",content:e.jsx("div",{className:"pb-snapshot-pop",role:"status",children:A?e.jsxs(e.Fragment,{children:[e.jsxs("strong",{children:["Snapshot captured ",ua(A.meta.capturedAt)]}),e.jsxs("span",{children:["Source: ",zn(A.meta.source)," · frozen metadata for print and export."]}),qe?e.jsxs(e.Fragment,{children:[e.jsx("span",{className:"pb-snapshot-state",children:"Build or output changed since capture."}),e.jsxs("button",{type:"button",className:"btn btn-sm pb-refresh-snapshot",onClick:Gn,children:[e.jsx(ga,{size:12,"aria-hidden":"true"})," Refresh from build"]})]}):null]}):e.jsx("span",{children:"No snapshot yet — captured on print, share or export."})}),children:[e.jsx("span",{className:"pb-snapshot-dot","aria-hidden":"true"}),e.jsx("span",{className:"pb-snapshot-chip-label",children:xa(A==null?void 0:A.meta,qe)})]})}),e.jsxs("button",{type:"button",className:"btn btn-sm pb-share-btn",onClick:()=>void Kn(),"aria-label":"Share",children:[e.jsx(ba,{size:14,"aria-hidden":"true"})," ",e.jsx("span",{className:"pb-btn-label",children:"Share"})]}),e.jsxs("button",{type:"button",className:"btn btn-sm pb-export-btn","aria-haspopup":"dialog","aria-expanded":pe,"aria-label":"Export Playbook",onClick:()=>ae(!0),children:[e.jsx(Nn,{size:14,"aria-hidden":"true"})," ",e.jsx("span",{className:"pb-btn-label",children:"Export"})]}),bt]})]})}),e.jsxs("div",{className:"pb-layout",children:[!f&&!v&&mt,e.jsxs("main",{className:"pb-main",children:[re===0?e.jsx("div",{className:"pb-empty",children:e.jsx(ma,{compact:!0,icon:e.jsx(mn,{size:20}),title:"No sections selected",line:e.jsxs(e.Fragment,{children:["Tick at least one section in ",e.jsx("strong",{children:"Sheet options"})," to build the printable Playbook."]}),actions:e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary",onClick:Jn,children:[e.jsx(dn,{size:13,"aria-hidden":"true"})," Open options"]})})}):e.jsxs(e.Fragment,{children:[e.jsx("div",{className:"pb-pager-anchor",ref:Ce,"aria-hidden":"true"}),e.jsxs("div",{className:"pb-pager",ref:We,role:"navigation","aria-label":"Playbook pages",children:[e.jsx("span",{className:"pb-pager-progress","aria-hidden":"true",children:e.jsx("span",{style:{width:`${re>0?(Ae+1)/re*100:0}%`}})}),e.jsxs("div",{className:"pb-pager-buttons",children:[e.jsxs("button",{type:"button",className:"btn btn-sm pb-pager-btn",onClick:()=>on(Ae-1),disabled:Ae<=0,"aria-label":"Previous page",children:[e.jsx(Ps,{size:14,"aria-hidden":"true"})," Prev"]}),e.jsxs("span",{className:"pb-pager-count","aria-live":"polite",children:[e.jsxs("span",{className:"pb-pager-page",children:["Page ",e.jsx("b",{children:Ae+1},Ae)," / ",re]}),e.jsx("span",{className:"pb-pager-section",children:(Qe==null?void 0:Qe.label)??""})]}),e.jsxs("button",{type:"button",className:"btn btn-sm pb-pager-btn",onClick:()=>on(Ae+1),disabled:Ae>=re-1,"aria-label":"Next page",children:["Next ",e.jsx(fa,{size:14,"aria-hidden":"true"})]})]}),e.jsxs("label",{className:"pb-pager-jump",children:[e.jsx("span",{children:"Section"}),e.jsxs("select",{className:"obs-field obs-field-sm pb-pager-select","aria-label":"Jump to section",defaultValue:"",onChange:s=>{const p=s.target.value;if(s.target.value="",p==="")return;const C=Number(p);Number.isFinite(C)&&on(C)},children:[e.jsx("option",{value:"",children:"Jump to section…"}),ie.toc.map(s=>e.jsxs("option",{value:s.page-1,children:[s.label," (p. ",s.page,")"]},`${s.sectionId}-${s.page}`))]})]}),e.jsxs("span",{className:"pb-pager-meta","data-testid":"pb-pager-meta",children:[re," page",re===1?"":"s"," · ",hn[T.preset].label," · ",T.pageSize==="letter"?"US Letter":"A4"]})]}),e.jsx("div",{className:"plan-sheet-wrap",ref:be,children:at.map(({pg:s,pi:p})=>{const C=v&&K.has(s.key),G=s.extraClass?` ${s.extraClass}`:"";return e.jsxs("article",{className:`plan-doc plan-page-sheet pb-sheet pb-page plan-sheet-${s.kind}${G}${s.continued?" is-continued":""}${C?" is-collapsed":""}`,id:s.pageInSection===1?`pb-section-${s.sectionId}`:`pb-page-${s.key}`,"aria-label":`${n.name} — ${s.label} (page ${p+1} of ${re})`,"data-page-key":s.key,children:[v&&e.jsxs("button",{type:"button",className:"pb-sheet-toggle","aria-expanded":!C,onClick:()=>{F(J=>{const me=new Set(J);return me.has(s.key)?me.delete(s.key):me.add(s.key),me})},children:[C?e.jsx(fa,{size:14,"aria-hidden":"true"}):e.jsx(Ye,{size:14,"aria-hidden":"true"}),C?"Expand page":"Collapse page"]}),e.jsx("div",{className:"plan-page-body",children:s.blocks}),e.jsxs("footer",{className:"plan-page-foot",children:[e.jsx("span",{className:"plan-page-foot-label",children:s.label}),e.jsx("span",{className:"plan-page-foot-meta",children:n.name}),e.jsxs("span",{className:"plan-page-foot-num",children:["Page ",p+1," / ",re]})]})]},s.key)})})]}),e.jsx("p",{className:"pb-attribution pb-screen-only",children:"Siralim Atlas · Playbook — unofficial fan-made planner, not affiliated with Thylacine Studios."})]}),f&&ct]}),ht,e.jsx(ns,{build:(A==null?void 0:A.build)??n,open:B,onClose:()=>ee(!1),onNotice:s=>h(s)}),e.jsx(ya,{open:pe,onClose:()=>ae(!1),title:"Export Playbook",subtitle:"Choose a format to download.",size:"md",children:e.jsxs("div",{className:"pb-export-sheet","data-testid":"pb-export-sheet",children:[e.jsxs("label",{className:"pb-opt-check",children:[e.jsx("input",{type:"checkbox",checked:le,onChange:s=>ge(s.target.checked)}),e.jsx("span",{children:"Match current Playbook selection & settings for documents"})]}),e.jsx("div",{className:"pb-export-options",children:Rs.map(s=>e.jsxs("div",{className:"pb-export-option","data-export-option":s.id,children:[e.jsxs("div",{className:"pb-export-option-main",children:[e.jsxs("strong",{children:[s.label," ",e.jsx("span",{className:"pb-export-ext",children:s.extension})]}),e.jsx("span",{children:s.description})]}),e.jsxs("div",{className:"pb-export-option-actions",children:[s.id==="markdown"&&e.jsxs("button",{type:"button",className:"btn btn-sm pb-md-preview-btn",onClick:()=>void Ya(),children:[e.jsx(mn,{size:13,"aria-hidden":"true"})," Preview"]}),e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary pb-export-download-btn",onClick:()=>nt(s.id),"data-export-action":s.id,children:[e.jsx(Nn,{size:13,"aria-hidden":"true"})," ",s.actionLabel]})]})]},s.id))}),e.jsx("p",{className:"pb-cov-note",children:"Shared links and exported files never include local check-off progress; printed checkboxes stay blank unless Print current ticks is enabled."})]})}),e.jsx(ya,{open:Q,onClose:()=>he(!1),title:"Markdown preview",subtitle:"Copy the Markdown, or download it from the Export sheet.",size:"lg",children:e.jsxs("div",{className:"pb-export-modal",children:[e.jsxs("label",{className:"pb-opt-check",children:[e.jsx("input",{type:"checkbox",checked:le,onChange:s=>{ge(s.target.checked),de(gn(s.target.checked,(A==null?void 0:A.meta)??un("markdown")))}}),e.jsx("span",{children:"Match current Playbook selection & settings"})]}),e.jsx("textarea",{className:"input pb-export-textarea",readOnly:!0,rows:16,value:_,"aria-label":"Markdown export",onFocus:s=>s.currentTarget.select()}),e.jsxs("div",{className:"pb-export-actions",children:[e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary",onClick:async()=>{const s=await hi(_);h(s?"Markdown copied.":"Clipboard blocked — select the text and copy it manually.")},children:[e.jsx(as,{size:13,"aria-hidden":"true"})," Copy Markdown"]}),e.jsx("button",{type:"button",className:"btn btn-sm",onClick:()=>{he(!1),ae(!0)},children:"Back to Export"})]}),e.jsx("p",{className:"pb-cov-note",children:"Shared links and exported files never include local check-off progress."})]})}),r&&e.jsxs("div",{className:"toast pb-toast",role:"status",children:[e.jsx(On,{size:14,"aria-hidden":"true"})," ",r,m&&e.jsx("button",{type:"button",className:"pb-toast-undo",onClick:qn,children:"Undo"})]})]})}export{Ii as PlaybookPage};
