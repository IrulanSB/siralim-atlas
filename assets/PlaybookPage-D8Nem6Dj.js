import{d6 as Ba,bX as ha,d7 as _t,d8 as Ds,a4 as Fs,d9 as Gs,da as ht,cP as _s,bA as Sn,bB as Aa,X as Ht,db as on,dc as qt,an as bn,c1 as Wn,cF as ue,cI as zn,cH as Jn,cG as Yn,dd as Vn,bj as Xn,bU as Kt,bT as Qn,de as Wt,df as Jt,bS as _n,dg as Sa,dh as Me,di as na,dj as Hs,dk as In,bc as Pn,bk as aa,bl as Ma,bz as ta,bg as sa,by as oa,c4 as Yt,cJ as Pe,cW as Vt,D as Zn,cf as Ra,ct as Xt,dl as Ea,dm as za,bd as Ua,dn as ia,j as e,T as rn,f as ge,ap as La,dp as Hn,bq as qs,c5 as ut,c6 as gt,dq as Ks,I as Ws,r as M,F as Oa,dr as Js,ds as Ys,o as Vs,a as Xs,u as Qs,e as Zs,cY as eo,h as no,dt as bt,bR as ao,bL as ft,Y as to,du as so,dv as xt,dw as ua,dx as yt,b as oo,dy as kt,L as Qt,dz as vt,_ as vn,ad as wt,dA as qn,al as io,C as jt,a0 as Nt,ab as $t,bu as ro,dB as lo,dC as po,dD as co,dE as St,dF as mo,b0 as ho,m as We,c as tn,dG as uo,ak as zt,dH as go,dI as bo}from"./index-VgA261Qz.js";import{M as It,C as fo,L as xo}from"./map-pin-B2lvZlR1.js";import{B as yo}from"./book-open-yOKwrWv4.js";import{E as Zt}from"./external-link-CyFCXgKs.js";import{S as ko}from"./ShareBuildModal-CLckNlrK.js";import{P as vo}from"./Motion-6kn6CqGB.js";import{e as wo,f as sn}from"./evaluate-qqix9KMn.js";import{b as jo}from"./benchmarkLadder-CSS8khSR.js";import{L as No,B as $o}from"./BuildWorkspaceNav-V4Ir1je3.js";import{A as So}from"./arrow-left-CSE9gPzh.js";import{F as Kn}from"./file-text-B0flZJhv.js";import{R as Ia}from"./rotate-ccw-o76VxgrP.js";import{A as zo,a as Io}from"./arrow-up-MAa2dTGk.js";import{S as Dn}from"./sliders-horizontal-6FucoH2x.js";import{P as Ct}from"./printer-jLrmztGa.js";import{E as Co}from"./ellipsis-DFCOmdg7.js";import{S as Tt}from"./share-2-CrJLJJ6_.js";import{D as ga}from"./download-B6kSpzfN.js";import{C as To}from"./chevron-left-Bt-39vIg.js";import{C as Po}from"./copy-DyhU8vb2.js";import{S as Bo}from"./shield-check-vCDvD_xK.js";import"./send-wTzp6tLt.js";import"./chart-column-BoevgCCZ.js";const Ao=["combat","dodge","crit","status","control","healing","stats","actions","timeline","specialization","parser"],Mo={resurrection:"healing",minions:"timeline"},Ro={combat:"Combat basics",dodge:"Dodge",crit:"Critical hits",status:"Status effects",control:"Control & targeting",healing:"Healing & resurrection",resurrection:"Healing & resurrection",stats:"Stats & scaling",actions:"Action limits",timeline:"Timeline & minions",minions:"Timeline & minions",specialization:"Specializations & named interactions",parser:"Parser & coverage contract"},es={"source-backed":"Source-backed","community-formula":"Community formula","explicit-assumption":"Explicit assumption","source-conflict":"Source conflict"};function mn(n){return n.replace(/\s+/g," ").trim()}function Eo(n,t=230){var r,c;const o=mn(n);if(o.length<=t)return o;const s=((c=(r=o.match(/^.*?[.!?](\s|$)/))==null?void 0:r[0])==null?void 0:c.trim())??"";if(s.length>=48&&s.length<=t)return s;const i=o.slice(0,t-1),a=i.lastIndexOf(" ");return`${(a>t*.55?i.slice(0,a):i).trimEnd()}…`}const Uo=new Set(Ds().map(mn)),Fn=(()=>{const n=[],t=new Set;for(const o of _t){const s=mn(o);!s||Uo.has(s)||t.has(s)||(t.add(s),n.push(s))}return n})();function Pt(n){return n?mn(n.headline||n.text):""}function Lo(){var s;const n=[],t=new Set,o=(i,a=230)=>{if(!i)return;const r=Eo(i,a);!r||t.has(r)||(t.add(r),n.push(r))};if(o(Fn[0],250),o(Fn[1],230),o(Pt(ha("crit.formula")),230),o(Pt(ha("dodge.formula")),230),o((s=ha("status.dot.potency"))==null?void 0:s.text,220),o(Fn[3],220),n.length<5)for(const i of Ba){if(n.length>=6)break;i.headline&&o(i.headline,220)}if(n.length<5)for(const i of Fn.slice(2)){if(n.length>=6)break;o(i,230)}return n.slice(0,7)}function Oo(){const n=new Map;for(const s of Ba){const i=Mo[s.category]??s.category,a=n.get(i)??[];a.push(s),n.set(i,a)}const t=new Set,o=[];for(const s of Ao)n.has(s)&&!t.has(s)&&(t.add(s),o.push(s));for(const s of n.keys())t.has(s)||o.push(s);return o.map(s=>({category:s,label:Ro[s]??s,entries:(n.get(s)??[]).map(i=>({id:i.id,headline:i.headline,text:i.text,confidence:i.confidence,source:i.source}))}))}function Do(){const n=new Set;for(const t of _t)n.add(mn(t));for(const t of Ba)t.headline&&n.add(mn(t.headline)),n.add(mn(t.text));return n}function ns(n){const t=Oo(),o=Lo(),s=Do(),i=[],a=[],r=[],c=new Set,m=new Set,k=new Set,d=Array.isArray(n==null?void 0:n.assumptions)?n.assumptions:[];for(const p of d){if(typeof p!="string")continue;const u=mn(p);if(u){if(u.startsWith("Warning: ")){const x=u.slice(9).trim();x&&!c.has(x)&&(c.add(x),i.push(x));continue}if(u.startsWith("Unmodeled: ")){const x=u.slice(11).trim();x&&!m.has(x)&&(m.add(x),a.push(x));continue}s.has(u)||k.has(u)||(k.add(u),r.push(u))}}const h=t.reduce((p,u)=>p+u.entries.length,0);return{summary:o,full:t,warnings:i,unmodeled:a,extras:r,totalCount:h+r.length}}function ba(n){const t={};for(const o of Object.keys(n??{}).sort()){const s=n==null?void 0:n[o];typeof s=="number"&&Number.isFinite(s)&&(t[o]=s)}return t}function Fo(n){return{name:(n.name??"").trim(),notes:(n.notes??"").replace(/\r\n?/g,`
`).trim(),specializationId:n.specializationId??null,ascensionAllSpecs:!!n.ascensionAllSpecs,party:(n.party??[]).map(t=>{var o,s,i,a,r,c,m,k,d,h,p,u;return{creatureId:t.creatureId??null,fusionId:t.fusionId??null,artifact:{typeId:((o=t.artifact)==null?void 0:o.typeId)??null,tier:((s=t.artifact)==null?void 0:s.tier)??1,extraUpgrade:!!((i=t.artifact)!=null&&i.extraUpgrade),statSlots:[...((a=t.artifact)==null?void 0:a.statSlots)??[null,null,null]],trickSlots:[...((r=t.artifact)==null?void 0:r.trickSlots)??[null,null]],spellSlotId:((c=t.artifact)==null?void 0:c.spellSlotId)??null},artifactTraitId:t.artifactTraitId??null,...ht(t.personality)?{personality:ht(t.personality)}:{},...typeof t.gemSlotBonus=="number"&&Number.isFinite(t.gemSlotBonus)&&t.gemSlotBonus>0?{gemSlotBonus:t.gemSlotBonus}:{},nether:{enabled:!!((m=t.nether)!=null&&m.enabled),rarity:((k=t.nether)==null?void 0:k.rarity)??0,traitIds:[...((d=t.nether)==null?void 0:d.traitIds)??[null,null,null]],spellIds:[...((h=t.nether)==null?void 0:h.spellIds)??[null,null,null]],extraGemSlots:((p=t.nether)==null?void 0:p.extraGemSlots)??0,note:((u=t.nether)==null?void 0:u.note)??""},gems:(t.gems??[]).map(x=>({spellId:x.spellId??null,tier:x.tier??1,propertyIds:[...x.propertyIds??[]]})),notes:t.notes??""}}),perkRanks:ba(n.perkRanks),anointments:[...n.anointments??[]],relics:(n.relics??[]).map(t=>({relicId:t.relicId??null,bearer:t.bearer??null,rank:t.rank??1})),cardTargets:ba(n.cardTargets),guildTargets:ba(n.guildTargets),itemNotes:Gs(n)}}function Bt(n){return JSON.stringify(Fo(n))}function as(n,t,o){const s=Fs(t,n);if(!s)return{record:null,isShared:!1,isEdited:!1,approved:!1,badgeLabel:null};const i=Bt(n)!==Bt(s.build),a=!i&&!!s.approvedAt;let r;return i?r="Based on approved shared build — locally edited":a?r="Approved build":r=o.stageLabel?`Shared build · ${o.stageLabel}`:"Shared build",{record:s,isShared:!0,isEdited:i,approved:a,badgeLabel:r}}function ts(n){var a,r,c;const t=((a=n.credit)==null?void 0:a.trim())||((r=n.author)==null?void 0:r.trim())||"Unknown submitter",o=(c=n.reviewer)==null?void 0:c.trim(),s=n.approvedAt||n.reviewedAt,i=o?`Reviewed & approved by ${o}${s?` (${At(s)})`:""}`:`Reviewed & approved${s?` (${At(s)})`:""}`;return`Shared build "${n.name||"Untitled build"}" by ${t} · ${i}`}function At(n){const t=new Date(n);return Number.isNaN(t.getTime())?n:t.toLocaleDateString("en-US",{year:"numeric",month:"short",day:"numeric"})}function Cn(n){if(n.kind!=="shared")return[];const t=i=>({...i,text:i.text.replace(/\r\n?/g,`
`).trim()}),o=Array.isArray(n.contentWarnings)?n.contentWarnings.map(i=>typeof i=="string"?i.trim():"").filter(Boolean):[];return[{key:"description",label:"Summary",text:n.description??""},{key:"setup",label:"Strategy & game plan",text:n.setup??""},{key:"turnOrder",label:"Opening, priority & turn order",text:n.turnOrder??""},{key:"macros",label:"Macros & combo lines",text:n.macros??""},{key:"statPriorities",label:"Stat, perk & gear priorities",text:n.statPriorities??""},{key:"matchups",label:"Bosses, gates & farming",text:n.matchups??""},{key:"whenToUse",label:"When to use",text:n.whenToUse??""},{key:"mandatory",label:"Mandatory pieces",text:n.mandatory??""},{key:"weakness",label:"Weaknesses & counters",text:n.weakness??""},{key:"gate",label:"Acquisition / gate notes",text:n.gate??""},{key:"anointNotes",label:"Anointment commentary",text:n.anointNotes??""},{key:"relicNotes",label:"Relic commentary",text:n.relicNotes??""},{key:"changelog",label:"Revision notes",text:n.changelog??""},{key:"contentWarnings",label:"Content notes",text:o.join(`
`)},{key:"reviewerNote",label:"Reviewer note",text:n.reviewerNote??""},{key:"provenanceNote",label:"Provenance",text:n.provenanceNote??""}].map(t).filter(i=>i.text.length>0)}function ss(n,t=3){const o=["description","setup","turnOrder","macros","weakness","gate","whenToUse","mandatory","anointNotes","relicNotes","statPriorities","matchups","changelog","contentWarnings","reviewerNote","provenanceNote"],s=new Map(o.map((i,a)=>[i,a]));return[...n].sort((i,a)=>(s.get(i.key)??99)-(s.get(a.key)??99)).slice(0,t)}function Da(n){const t=(n??"").replace(/\r\n?/g,`
`).trim();if(!t)return{localText:"",optimizerText:"",localLines:[],localParagraphs:[],optimizerLines:[]};const o=t.split(`
`);let s=-1;for(let c=0;c<o.length;c+=1)if(/^Optimized build from\b/i.test(o[c].trim())||/^Optimization record\b/i.test(o[c].trim())){s=c;break}if(s<0){const c=t;return{localText:c,optimizerText:"",localLines:[c],localParagraphs:[c],optimizerLines:[]}}const i=o.slice(0,s).join(`
`).trim(),a=o.slice(s).join(`
`).trim(),r=i?i.split(/\n{2,}/).map(c=>c.trim()).filter(Boolean):[];return{localText:i,optimizerText:a,localLines:r,localParagraphs:r,optimizerLines:a?a.split(`
`).map(c=>c.trim()).filter(Boolean):[]}}function Go(n,t=64){return n.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,t).replace(/-+$/g,"")||"item"}function os(n,t){return`${n}|${t}`}function is(n){const t=[],o=new Map,s={},i=new Map,a=new Map;let r=0;n.phases.forEach((h,p)=>{const u=[];h.steps.forEach((x,ae)=>{r+=1;const _=`step:${h.meta.id}:${x.kind}:${Go(x.title)}`,w=(a.get(_)??0)+1;a.set(_,w);const ce=w>1?`${_}~${w}`:_,H=`${h.meta.id}:${x.id}`,ze={key:ce,legacyKey:H,phaseId:h.meta.id,phaseIndex:p,stepIndex:ae,number:r,step:x};t.push(ze),u.push(ce),i.set(ce,ze),s[H]||(s[H]=ce)}),o.set(h.meta.id,u)});const c=[],m=new Map,k=new Map,d=new Set;for(const h of n.shopping){const p=[];for(const u of h.items){const x=os(h.category,u.id),ae=(k.get(x)??0)+1;k.set(x,ae);const _=ae>1?`${x}~${ae}`:x;p.push(_),c.push(_),d.add(_)}m.set(h.category,p)}return{steps:t,stepKeysByPhase:o,shopKeys:c,shopKeyByCategory:m,legacyStepMap:s,validStepKeys:new Set(t.map(h=>h.key)),validShopKeys:d,stepByKey:i}}function _o(n){return{steps:n.validStepKeys,shop:n.validShopKeys,legacyStepMap:n.legacyStepMap}}function ea(n,t){let o=2166136261;for(let s=0;s<t.length;s+=1)o^=t.charCodeAt(s),o=Math.imul(o,16777619);return`pb-${n}-${(o>>>0).toString(36)}`}function Ho(n,t,o){const s=new Set;for(const p of o.steps){const u=t.validStepKeys.has(p)?p:t.legacyStepMap[p];u&&t.validStepKeys.has(u)&&s.add(u)}const i=new Set;for(const p of o.shop)t.validShopKeys.has(p)&&i.add(p);const a=n.phases.map(p=>{const u=t.stepKeysByPhase.get(p.meta.id)??[],x=u.reduce((ae,_)=>ae+(s.has(_)?1:0),0);return{phaseId:p.meta.id,title:p.meta.title,band:p.meta.band,total:u.length,done:x,pct:u.length>0?Math.round(x/u.length*100):0,keys:u}}),r=t.steps.length,c=a.reduce((p,u)=>p+u.done,0),m=t.shopKeys.length,k=t.shopKeys.reduce((p,u)=>p+(i.has(u)?1:0),0),d=r+m,h=c+k;return{phases:a,doneSteps:c,totalSteps:r,doneShop:k,totalShop:m,doneTotal:h,totalTotal:d,pct:d>0?Math.round(h/d*100):0}}function qo(n,t,o){const s=new Set(o.steps);for(const a of n.steps){if(s.has(a.key))continue;const r=t.phases[a.phaseIndex];return{kind:"step",key:a.key,domId:ea("step",a.key),label:`Step ${a.number}: ${a.step.title}`,phaseTitle:r==null?void 0:r.meta.title}}const i=new Set(o.shop);for(const a of t.shopping){const r=n.shopKeyByCategory.get(a.category)??[];for(let c=0;c<a.items.length;c+=1){const m=r[c];if(!(!m||i.has(m)))return{kind:"shop",key:m,domId:ea("shop",m),label:`Buy ${a.items[c].name} (${a.items[c].qty})`}}}return null}function rs(n){return JSON.stringify({preset:n.preset,sections:n.sections,pageSize:n.pageSize,margins:n.margins,colorMode:n.colorMode,assumptions:n.assumptions,detail:n.detail})}function Ko(n){var o,s,i,a;const t=[];return(o=n.baseline)!=null&&o.guildBonuses&&t.push("Guild bonuses"),(s=n.baseline)!=null&&s.mastery&&t.push("Max Mastery"),(i=n.baseline)!=null&&i.knowledge&&t.push("Knowledge rank C"),(a=n.baseline)!=null&&a.personality&&t.push("Optimal Personality"),t.length>0?t:["Neutral baselines"]}function Wo(n,t,o){const s=Array.isArray(t==null?void 0:t.waves)?t.waves:[],i=s.length,a=s.reduce((r,c)=>r+(Array.isArray(c)?c.length:0),0);return{scenarioId:(t==null?void 0:t.id)??n.scenarioId??n.scenario,scenarioName:(t==null?void 0:t.name)??(o==null?void 0:o.label)??n.scenario,scenarioKind:(t==null?void 0:t.kind)??n.scenario,scenarioDetail:(o==null?void 0:o.detail)??(t==null?void 0:t.description)??"",objective:(t==null?void 0:t.objective)??"dummy",allyLevel:(t==null?void 0:t.allyLevel)??n.level,enemyLevel:(t==null?void 0:t.enemyLevel)??n.enemyLevel??n.level,realmDepth:(t==null?void 0:t.realmDepth)??n.realmDepth??1,horizon:n.horizon,gearMode:n.gearMode,baselines:Ko(n),waveCount:i,enemyCount:a}}function Mt(n){const{build:t,config:o,data:s,simOptions:i,resolvedSim:a,simSummary:r,source:c}=n;return{capturedAt:(n.now??new Date).toISOString(),buildId:t.id,buildName:t.name||"Untitled build",buildUpdatedAt:t.updatedAt,dataSnapshot:s.meta.snapshot,steamBuildId:s.meta.steamBuildId||"",ruleset:s.meta.ruleset||"2.0",preset:o.preset,sections:[...o.sections],configKey:rs(o),assumptions:o.assumptions,pageSize:o.pageSize,margins:o.margins,colorMode:o.colorMode,source:c,sim:i?Wo(i,a,r??void 0):null}}function Jo(n,t,o){return n?n.buildId!==t.id||n.buildUpdatedAt!==t.updatedAt||n.configKey!==rs(o):!1}function Ca(n){const t=new Date(n);return Number.isNaN(t.getTime())?"—":`${String(t.getHours()).padStart(2,"0")}:${String(t.getMinutes()).padStart(2,"0")}`}function ls(n){if(!n)return"—";const t=new Date(n);return Number.isNaN(t.getTime())?"—":`${String(t.getHours()).padStart(2,"0")}:${String(t.getMinutes()).padStart(2,"0")}`}function Rt(n,t){return n?`Snapshot ${Ca(n.capturedAt)}${t?" · stale":""}`:"Snapshot"}function fa(n){switch(n){case"print":return"print";case"share":return"share";case"markdown":return"Markdown";case"html":return"HTML";case"json":return"JSON";default:return n}}function Yo(n,t){let o=n.sections.filter(i=>i!=="commentary"||t.hasPilotNotes);if(!t.isOverride&&t.hasBuildNotes&&!o.includes("notes")){const i=[...o],a=i.findIndex(r=>r==="pilot"||r==="numbers");a>=0?i.splice(a,0,"notes"):i.push("notes"),o=i}return o.length===n.sections.length&&o.every((i,a)=>i===n.sections[a])?n:{...n,sections:o,detail:{...n.detail}}}const Fa="https://siralimultimate.wiki.gg/wiki/Guilds",Ga="Siralim Ultimate Wiki — Guilds",xa="No source recorded for this item in the 2.0 snapshot.";function Fe(n){const t=Math.round(Number.isFinite(n)?n:0);if(t<=0)return"0";const o=[[1e3,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]];let s=t,i="";for(const[a,r]of o)for(;s>=a;)i+=r,s-=a;return i}function gn(n){const t=n.artifact,o=!!t.typeId||t.tier!==1||t.extraUpgrade||t.spellSlotId!=null||t.statSlots.some(Boolean)||t.trickSlots.some(Boolean)||n.artifactTraitId!=null,s=n.nether,i=s.enabled||s.rarity!==0||s.traitIds.some(Boolean)||s.spellIds.some(Boolean)||s.extraGemSlots!==0||!!s.note.trim(),a=n.gems.some(r=>r.spellId!=null||r.tier!==1||r.propertyIds.some(Boolean));return!n.creatureId&&!n.fusionId&&!o&&!i&&!a&&!n.notes.trim()}function Tn(n){const t=new Set,o=[];for(const s of n??[]){const i=JSON.stringify([s.kind,s.label,s.detail??"",s.evidence??"",s.confidence,s.evidenceUrl??"",s.location??"",s.cost??"",s.prerequisites??""]);t.has(i)||(t.add(i),o.push(s))}return o}function Vo(n,t){return{kind:"guild",label:Ga,detail:`${n.name}: ${n.bonuses.join(", ")}. Currency: ${n.currency}. ${t.reference.guildNotes}`,evidence:"wiki",confidence:"community",evidenceUrl:Fa,location:`Receptionist: ${n.receptionist}`,prerequisites:n.unlock}}function Et(n){return n.length>1?`Gems ${n.join(" & ")}`:`Gem ${n[0]}`}function Xo(n,t){const o=[],s=(d,h,p)=>{o.push({key:d,title:h,claims:Tn(p)})};if(n.creatureId){const d=t.creatureById.get(n.creatureId);d?s(`creature:${d.id}`,`Creature — ${d.name}`,d.acquisition):s(`creature-missing:${n.creatureId}`,"Creature — unknown entry",[])}if(n.fusionId){const d=t.creatureById.get(n.fusionId);d?s(`fusion:${d.id}`,`Fusion partner — ${d.name}`,d.acquisition):s(`fusion-missing:${n.fusionId}`,"Fusion partner — unknown entry",[])}const i=[..._s(n,t)];if(!n.nether.enabled)for(const d of n.nether.traitIds)d&&!i.some(h=>h.traitId===d&&h.source==="Nether Stone")&&i.push({traitId:d,source:"Nether Stone"});const a=new Set;for(const d of i){const h=`${d.source}:${d.traitId}`;if(a.has(h))continue;a.add(h);const p=t.traitById.get(d.traitId);p?s(`trait:${d.source}:${p.id}`,`Trait (${d.source}) — ${p.name}`,p.acquisition):s(`trait-missing:${d.source}:${d.traitId}`,`Trait (${d.source}) — unknown entry`,[])}const r=new Set;for(const d of[...n.artifact.statSlots,...n.artifact.trickSlots]){if(!d||r.has(d))continue;r.add(d);const h=t.artModById.get(d);if(h){const p=h.materialName&&h.materialName!==h.name?`${h.materialName} (${h.name})`:h.materialName||h.name;s(`artmod:${h.id}`,`Artifact material — ${p}`,h.acquisition)}else s(`artmod-missing:${d}`,"Artifact material — unknown entry",[])}if(n.artifact.spellSlotId){const d=t.spellById.get(n.artifact.spellSlotId);d?s(`artifact-spell:${d.id}`,`Artifact Spell Slot — ${d.name}`,d.acquisition):s(`artifact-spell-missing:${n.artifact.spellSlotId}`,"Artifact Spell Slot — unknown entry",[])}const c=new Set;for(const d of n.nether.spellIds){if(!d||c.has(d))continue;c.add(d);const h=t.spellById.get(d);h?s(`nether-spell:${h.id}`,`Nether Stone spell — ${h.name}`,h.acquisition):s(`nether-spell-missing:${d}`,"Nether Stone spell — unknown entry",[])}const m=new Map,k=new Map;n.gems.forEach((d,h)=>{const p=h+1;if(d.spellId){const u=m.get(d.spellId)??[];u.push(p),m.set(d.spellId,u)}for(const u of d.propertyIds){if(!u)continue;const x=k.get(u)??[];x.includes(p)||x.push(p),k.set(u,x)}});for(const[d,h]of m){const p=t.spellById.get(d),u=Et(h);p?s(`gem-spell:${p.id}`,`Spell Gem spell — ${p.name} (${u})`,p.acquisition):s(`gem-spell-missing:${d}`,`Spell Gem spell — unknown entry (${u})`,[])}for(const[d,h]of k){const p=t.gemPropById.get(d),u=Et(h);if(p){const x=p.materialName?` (${p.materialName})`:"";s(`gem-prop:${p.id}`,`Spell Gem property — ${p.name}${x} (${u})`,p.acquisition)}else s(`gem-prop-missing:${d}`,`Spell Gem property — unknown entry (${u})`,[])}return o}function Qo(n,t,o){const s=[],i=(c,m,k)=>{s.push({key:c,title:m,claims:Tn(k)})};if(n.specializationId){const c=o.specById.get(n.specializationId);c?i(`spec:${c.id}`,`Specialization — ${c.name}`,c.unlock??[]):i(`spec-missing:${n.specializationId}`,"Specialization — unknown entry",[])}const{ranks:a}=Sn(n,t);for(const c of Aa(n,t)){const m=a[c.id]??0;m<=0||i(`perk:${c.id}`,`Perk — ${c.name} (rank ${m}/${c.ranks})`,c.acquisition)}const r=new Set;for(const c of n.anointments){if(r.has(c))continue;r.add(c);const m=o.perkById.get(c);m?i(`anointment:${m.id}`,`Anointment — ${m.name} (${m.specName})`,m.acquisition):i(`anointment-missing:${c}`,"Anointment — unknown entry",[])}for(const c of n.relics){if(!c.relicId)continue;const m=o.relicById.get(c.relicId);m?i(`relic:${m.id}`,`Relic — ${m.name}`,m.acquisition):i(`relic-missing:${c.relicId}`,"Relic — unknown entry",[])}for(const[c,m]of Object.entries(n.cardTargets)){if(!m)continue;const k=o.cardById.get(c);k?i(`cardset:${k.id}`,`Card set — ${k.family} (target Tier ${Fe(m)})`,k.acquisition):i(`cardset-missing:${c}`,`Card set — unknown entry (target Tier ${Fe(m)})`,[])}for(const[c,m]of Object.entries(n.guildTargets)){if(!m)continue;const k=t.reference.guilds.find(d=>d.id===c);k?i(`guild:${k.id}`,`Guild — ${k.name} (target rank ${m})`,[Vo(k,t)]):i(`guild-missing:${c}`,`Guild — unknown entry (target rank ${m})`,[])}return s}function ps(n,t,o){const s=[];return n.party.forEach((i,a)=>{if(gn(i))return;const r=i.creatureId?o.creatureById.get(i.creatureId):null,c=(r==null?void 0:r.name)??(i.creatureId?"Unknown creature":"No creature chosen");s.push({slotIndex:a,slotLabel:`Slot ${a+1}`,heading:`Slot ${a+1} — ${c}`,items:Xo(i,o)})}),{party:s,team:Qo(n,t,o)}}function W(n){return String(n??"").replace(/\s+/g," ").trim()}function I(n){return W(n).replace(/([\\`*\[\]|<>])/g,"\\$1")}function Zo(n){return String(n??"").replace(/\r\n?/g,`
`).trim().split(`
`).map(t=>t.replace(/([\\`*\[\]|<>])/g,"\\$1")).join(`
`)}function Ge(n){return W(n).replace(/\|/g,"\\|")}function we(n){return Number.isFinite(n)?n.toLocaleString("en-US"):"—"}function cs(n){return n.meta.sourceRegistry??n.rules.sourceRegistry??n.rules.meta.sources??[]}function ds(n){const t=n.evidence&&n.evidence!=="none"?n.evidence:n.confidence;return ia(t)}function ms(n,t){return!n.evidence||n.evidence==="none"?"":t?Me(W(t.label)):ia(n.evidence)}function Gn(n,t){const o=Me(Ea[n.kind]??na(n.kind||"unknown")),s=ds(n),i=[],a=Me(W(n.detail));a&&i.push(a),n.location&&i.push(`Where: ${Me(W(n.location))}`),n.cost&&i.push(`Cost: ${Me(W(n.cost))}`),n.prerequisites&&i.push(`Requires: ${Me(W(n.prerequisites))}`);const r=n.evidence?cs(t).find(d=>d.id===n.evidence):void 0,c=ms(n,r);c&&i.push(`Evidence: ${c}`);const m=za(n.evidenceUrl)??za(r==null?void 0:r.url);return m&&i.push(`Link: ${m}`),`- **${I(Me(n.label)||"Untitled claim")}** (${o}, ${s})${i.length?` — ${i.join(" · ")}`:""}`}function Ut(n,t,o){const s=Me(Ea[n.kind]??na(n.kind||"unknown")),i=ds(n),a=n.evidence?cs(t).find(d=>d.id===n.evidence):void 0,r=ms(n,a),m=[Me(W(n.detail)),n.location?`Where: ${Me(W(n.location))}`:"",n.cost?`Cost: ${Me(W(n.cost))}`:"",n.prerequisites?`Requires: ${Me(W(n.prerequisites))}`:"",r?`Evidence: ${r}`:""].filter(Boolean),k=I(Me(n.label)||"Untitled claim");return`  - [${o}] **${k}** (${s}, ${i})${m.length?` — ${m.join(" · ")}`:""}`}function Lt(n,t){if(!n)return"none";const o=t.traitById.get(n);return o?`${o.name} — ${W(o.text)}`:"unknown trait entry"}function hs(n,t){const o=n.creatureId?t.creatureById.get(n.creatureId)??null:null,s=n.fusionId?t.creatureById.get(n.fusionId)??null:null,i=Ua(n,t);if(!i)return null;const a=(o==null?void 0:o.baseStats)??null,r=(s==null?void 0:s.baseStats)??null,c=!!(a&&r),m=["health","attack","intelligence","defense","speed","total"],k={health:"health",attack:"attack",intelligence:"intelligence",defense:"defense",speed:"speed",total:"total"};return c&&a?`fused base stats: ${m.map(h=>`${k[h]} ${we(a[h])} → ${we(i[h])}`).join(" · ")}`:`base stats: ${m.map(d=>`${we(i[d])} ${k[d]}`).join(" · ")}`}function ei(n,t,o,s,i){var Ne;const a=[],r=n.creatureId?s.creatureById.get(n.creatureId)??null:null,c=n.fusionId?s.creatureById.get(n.fusionId)??null:null,m=(r==null?void 0:r.name)??(n.creatureId?"Unknown creature":"No creature chosen");if(a.push(`### Slot ${t+1} — ${I(m)}${c?` + ${I(c.name)}`:""}`),r){const he=[Pn(n,s)||r.klass||"Unknown class",r.race?`${r.race} race`:null,r.family?`${r.family} family`:null].filter(Boolean);a.push(`- **Class / tags:** ${he.join(" · ")}`)}else n.creatureId&&a.push(`- **Creature:** unknown entry (id \`${n.creatureId}\` not in snapshot ${o.meta.snapshot}).`);const k=hs(n,s);k&&a.push(`- **Stats:** ${I(k)}`);const d=aa(o,n.personality);d&&a.push(`- **Personality:** ${I(d.name)} (${I(Ma(d))})`);const h=[],p=oa(n,s),u=p?s.traitById.get(p):null;u&&h.push(`innate ${u.name}`);const x=ta(n,s),ae=x?s.traitById.get(x):null;ae&&h.push(`fused ${ae.name}`);const _=sa(o);if(n.artifactTraitId){const Y=s.traitById.get(n.artifactTraitId);h.push(`artifact ${(Y==null?void 0:Y.name)??"unknown trait"}${n.artifact.tier<_.artifactTraitTier?` (needs tier ${_.artifactTraitTier})`:""}`)}for(const Y of n.nether.traitIds)Y&&h.push(`nether ${((Ne=s.traitById.get(Y))==null?void 0:Ne.name)??"unknown trait"}`);h.length&&a.push(`- **Traits:** ${I(h.join(" · "))}`);const w=n.artifact;if(!!w.typeId||w.tier!==1||w.extraUpgrade||w.spellSlotId!=null||w.statSlots.some(Boolean)||w.trickSlots.some(Boolean)||n.artifactTraitId!=null){const Y=w.typeId?s.artifactTypeById.get(w.typeId)??null:null,he=[`${(Y==null?void 0:Y.name)??"Artifact"} T${w.tier}/${_.maxTier}${w.extraUpgrade?" + extra":""}`];if(w.statSlots.forEach((B,L)=>{if(!B)return;const te=s.artModById.get(B);he.push(`Stat ${Fe(L+1)}: ${(te==null?void 0:te.name)??"unknown material"}`)}),w.trickSlots.forEach((B,L)=>{if(!B)return;const te=s.artModById.get(B);he.push(`Trick ${Fe(L+1)}: ${(te==null?void 0:te.name)??"unknown material"}`)}),w.spellSlotId){const B=s.spellById.get(w.spellSlotId);he.push(`Spell: ${(B==null?void 0:B.name)??"unknown spell"}${w.tier<_.artifactSpellTier?` (needs tier ${_.artifactSpellTier})`:""}`)}a.push(`- **Artifact:** ${I(he.join(" · "))}`)}const H=n.nether,ze=H.traitIds.filter(Y=>!!Y),ne=H.spellIds.filter(Y=>!!Y);if(H.enabled||ze.length>0||ne.length>0||H.extraGemSlots>0||!!H.note.trim()){const Y=[H.enabled?"Nether Slot enabled":"Nether Slot off"];ze.length&&Y.push(`traits: ${ze.map(he=>{var B;return((B=s.traitById.get(he))==null?void 0:B.name)??"unknown"}).join(", ")}`),ne.length&&Y.push(`spells: ${ne.map(he=>{var B;return((B=s.spellById.get(he))==null?void 0:B.name)??"unknown"}).join(", ")}`),H.extraGemSlots>0&&Y.push(`+${H.extraGemSlots} gem slot${H.extraGemSlots===1?"":"s"}`),H.note.trim()&&Y.push(W(H.note)),a.push(`- **Nether Stone:** ${I(Y.join(" · "))}`)}const de=n.gems.map((Y,he)=>{const B=Y.spellId?s.spellById.get(Y.spellId)??null:null,L=Y.propertyIds.filter(te=>!!te).map(te=>{var V;return((V=s.gemPropById.get(te))==null?void 0:V.name)??"Unknown property"});return!Y.spellId&&Y.tier===1&&L.length===0?null:`Gem ${he+1}: ${Y.spellId?(B==null?void 0:B.name)??"Unknown spell":"empty spell"} (Tier ${Y.tier}${L.length?` · ${L.join(", ")}`:""})`}).filter(Y=>!!Y);if(de.length&&a.push(`- **Spell Gems:** ${I(de.join("; "))}`),i){const Y=ue(i,Pe("artifact",t)),he=ue(i,Pe("gems",t));Y.trim()&&a.push(`- **Artifact note:** ${W(Y)}`),he.trim()&&a.push(`- **Spell Gems note:** ${W(he)}`)}const $e=(i?ue(i,Pe("slot",t)):"")||n.notes;return $e.trim()&&a.push(`- **Slot commentary:** ${W($e)}`),a.push(""),a}function ni(n,t,o,s,i,a="full"){if(a==="compact")return ei(n,t,o,s,i);const r=[],c=n.creatureId?s.creatureById.get(n.creatureId)??null:null,m=(c==null?void 0:c.name)??(n.creatureId?"Unknown creature":"No creature chosen");r.push(`### Slot ${t+1} — ${I(m)}`,"");const k=n.fusionId?s.creatureById.get(n.fusionId)??null:null;if(c){const L=Pn(n,s)||"Unknown class",te=k&&k.klass&&k.klass!==c.klass?`class from fusion with ${k.name}`:null,V=[te?`${L} (${te})`:L,c.race?`${c.race} race`:null,c.family?`${c.family} family`:null,c.isNew2_0?"New in 2.0":null].filter(Boolean);r.push(`- **Creature:** ${I(c.name)} — ${V.join(" · ")}`);const C=hs(n,s);C?r.push(`- **Effective stats:** ${I(C)}`):r.push("- **Effective stats:** not documented in this snapshot.")}else n.creatureId?r.push(`- **Creature:** unknown entry (id \`${n.creatureId}\` is not in snapshot ${o.meta.snapshot}).`):r.push("- **Creature:** no creature chosen.");const d=aa(o,n.personality);d&&r.push(`- **Personality:** ${I(d.name)} — ${I(Ma(d))} (Game Codex; overrides the sim Personality baseline for this slot).`);const h=n.fusionId?s.creatureById.get(n.fusionId)??null:null;if(h){const L=ta(n,s),te=L?s.traitById.get(L)??null:null,V=[h.klass,h.race?`${h.race} race`:null,h.family?`${h.family} family`:null].filter(Boolean).join(" · ");r.push(`- **Fusion partner:** ${I(h.name)} (${V||"unknown"}) — fused trait: ${te?`${I(te.name)} — ${W(te.text)}`:h.traitName?I(h.traitName):"unknown trait"}`)}else n.fusionId?r.push(`- **Fusion partner:** unknown entry (id \`${n.fusionId}\` is not in this snapshot).`):r.push("- **Fusion partner:** none planned.");const p=sa(o),u=oa(n,s);if(r.push(`- **Innate trait:** ${u?Lt(u,s):"none"}`),n.artifactTraitId){const L=n.artifact.tier<p.artifactTraitTier?` _(Trait Slot unlocks at Artifact tier ${p.artifactTraitTier})_`:"";r.push(`- **Artifact trait:** ${Lt(n.artifactTraitId,s)}${L}`)}else r.push("- **Artifact trait:** none planned.");const x=n.nether.traitIds.filter(L=>!!L),ae=n.nether.spellIds.filter(L=>!!L);if(x.length>0){const L=x.map(te=>{const V=s.traitById.get(te);return V?`${I(V.name)} — ${W(V.text)}`:"unknown trait"});r.push(`- **Nether Stone traits:** ${L.join("; ")}${n.nether.enabled?"":" _(Nether blueprint is turned off)_"}`)}else r.push(`- **Nether Stone traits:** ${n.nether.enabled?"none planned":"none"}`);const _=n.artifact,w=_.typeId?s.artifactTypeById.get(_.typeId)??null:null,ce=n.artifactTraitId?s.traitById.get(n.artifactTraitId)??null:null,H=_.spellSlotId?s.spellById.get(_.spellSlotId)??null:null,ze=!!_.typeId||_.tier!==1||_.extraUpgrade||_.spellSlotId!=null||_.statSlots.some(Boolean)||_.trickSlots.some(Boolean)||n.artifactTraitId!=null,ne=Yt(_.tier,_.extraUpgrade,o);if(r.push("","**Artifact**",""),!ze)r.push("- No Artifact planned.");else{if(w?r.push(`- **Type:** ${I(w.name)} — base stat ${W(w.stat)}; trigger: ${W(w.trigger)} (${w.proc}% chance to cast the Spell Slot spell)${_.extraUpgrade?"; extra upgrade owned":""}`):r.push(`- **Type:** ${_.typeId?"unknown Artifact type entry":"no type chosen"}`),r.push(`- **Tier:** ${_.tier} / ${p.maxTier}${_.extraUpgrade?" + extra upgrade (Nether Slot)":""}`),r.push(`- **Cost:** ${we(ne.total)} Brimstone total (${we(ne.tierCost)} craft + tier upgrades${ne.extraUpgrade?` + ${we(ne.extraUpgrade)} extra upgrade`:""})`),_.extraUpgrade&&_.tier<p.netherTier&&r.push(`- **Note:** the extra upgrade requires Artifact tier ${p.netherTier}.`),_.statSlots.forEach((L,te)=>{const V=`Stat Slot ${Fe(te+1)}`;if(!L){r.push(`- **${V}:** empty`);return}const C=s.artModById.get(L),Oe=p.statSlotTiers[te]??p.statSlotTiers[p.statSlotTiers.length-1]??3,Q=_.tier<Oe?` _(locked until tier ${Oe})_`:"",F=C?W(C.text):"";r.push(`- **${V}:** ${C?`${I(C.name)} — material ${I(C.materialName)}${F?` · ${F}`:""}`:"unknown material entry"}${Q}`)}),_.trickSlots.forEach((L,te)=>{const V=`Trick Slot ${Fe(te+1)}`;if(!L){r.push(`- **${V}:** empty`);return}const C=s.artModById.get(L),Oe=p.trickSlotTiers[te]??p.trickSlotTiers[p.trickSlotTiers.length-1]??5,Q=_.tier<Oe?` _(locked until tier ${Oe})_`:"",F=C?W(C.text):"";r.push(`- **${V}:** ${C?`${I(C.name)} — material ${I(C.materialName)}${F?` · ${F}`:""}`:"unknown material entry"}${Q}`)}),n.artifactTraitId){const L=_.tier<p.artifactTraitTier?` _(locked until tier ${p.artifactTraitTier})_`:"";r.push(`- **Trait Slot:** ${ce?I(ce.name):"unknown trait entry"}${L}`)}else r.push("- **Trait Slot:** empty");if(_.spellSlotId){const L=_.tier<p.artifactSpellTier?` _(locked until tier ${p.artifactSpellTier})_`:"";r.push(`- **Spell Slot:** ${H?`${I(H.name)} (${H.klass||"Unknown class"} spell${H.charges!=null?`, ${H.charges} charges`:""}) — ${W(H.text)}`:"unknown spell entry"}${L}`)}else r.push("- **Spell Slot:** empty")}const je=ue(i,Pe("artifact",t));je.trim()&&r.push(`- **Artifact note:** ${W(je)}`);const de=n.nether;if(de.enabled||x.length>0||ae.length>0||de.extraGemSlots>0||!!de.note.trim()){r.push("",`**Nether Stone blueprint** (${de.enabled?"Nether Slot enabled":"turn off — slot not enabled"})`,""),r.push(`- **Rarity budget:** ${we(de.rarity)}`),r.push(`- **Traits (${x.length}/${o.rules.netherStoneRules.maxTraits}):** ${x.length?x.map(te=>{const V=s.traitById.get(te);return V?I(V.name):"unknown trait"}).join(", "):"none"}`),r.push(`- **Spells (${ae.length}/${o.rules.netherStoneRules.maxSpells}):** ${ae.length?ae.map(te=>{const V=s.spellById.get(te);return V?I(V.name):"unknown spell"}).join(", "):"none"}`),r.push(`- **Extra Spell Gem slots:** ${de.extraGemSlots}`);const L=ue(i,Pe("nether",t))||de.note;L.trim()&&r.push(`- **Note:** ${W(L)}`)}const Ne=n.gems.some(L=>L.spellId!=null||L.tier!==1||L.propertyIds.some(Boolean)),Y=Vt(n,o,s,i,t);r.push("",`**Spell Gems** (${Y} slot${Y===1?"":"s"} available)`,""),Ne?(r.push("| # | Spell | Class | Charges | Tier | Properties |","|---|---|---|---|---|---|"),n.gems.forEach((L,te)=>{const V=L.spellId?s.spellById.get(L.spellId)??null:null,C=L.spellId?V?V.name:"Unknown spell":"—",Oe=(V==null?void 0:V.klass)||"—",Q=V&&V.charges!=null?String(V.charges):"—",F=L.propertyIds.filter(se=>!!se).map(se=>{var J;return((J=s.gemPropById.get(se))==null?void 0:J.name)??"Unknown property"});r.push(`| ${te+1} | ${Ge(C)} | ${Ge(Oe)} | ${Ge(Q)} | ${L.tier} | ${F.length?Ge(F.join(", ")):"—"} |`)})):r.push("- No Spell Gems planned.");const he=ue(i,Pe("gems",t));he.trim()&&r.push("",`**Spell Gems note:** ${W(he)}`);const B=ue(i,Pe("slot",t))||n.notes;return B.trim()&&r.push("",`**Slot commentary:** ${W(B)}`),r.push(""),r}function ai(n){const t=Hs();if(!n)return{config:{...t,sections:["summary","overview","slots","team","route","shopping","sources","commentary","notes","pilot","numbers"]},legacyFull:!0};if(n.matchSelection===!1)return{config:{...t,preset:"full",sections:["summary","overview","slots","team","route","shopping","sources","commentary","notes","pilot","numbers"],assumptions:"full",detail:{...t.detail,slots:"full",coverage:"full",sources:"full",turnLog:!0,printTicks:n.printTicks??!1}},legacyFull:!0};if(n.config){let o=In(n.config,t);return n.sections&&(o={...o,sections:[...n.sections]}),n.preset&&(o={...o,preset:n.preset}),n.assumptions&&(o={...o,assumptions:n.assumptions}),n.sourcesMode&&(o={...o,detail:{...o.detail,sources:n.sourcesMode}}),n.slotsDetail&&(o={...o,detail:{...o.detail,slots:n.slotsDetail}}),n.coverage&&(o={...o,detail:{...o.detail,coverage:n.coverage}}),n.turnLog!=null&&(o={...o,detail:{...o.detail,turnLog:n.turnLog}}),n.printTicks!=null&&(o={...o,detail:{...o.detail,printTicks:n.printTicks}}),{config:o,legacyFull:!1}}if(n.sections||n.preset||n.assumptions||n.sourcesMode||n.slotsDetail||n.coverage||n.turnLog!=null||n.printTicks!=null){const o=n.preset??t.preset;return{config:In({...t,preset:o,...n.sections?{sections:n.sections}:{},...n.assumptions?{assumptions:n.assumptions}:{},detail:{...t.detail,...o==="compact"?{slots:"compact",coverage:"brief",sources:"index",turnLog:!1}:{},...n.sourcesMode?{sources:n.sourcesMode}:{},...n.slotsDetail?{slots:n.slotsDetail}:{},...n.coverage?{coverage:n.coverage}:{},...n.turnLog!=null?{turnLog:n.turnLog}:{},...n.printTicks!=null?{printTicks:n.printTicks}:{}}},t),legacyFull:!1}}return{config:t,legacyFull:!1}}function Ot(n,t,o){return o&&t.has(n)?"[x]":"[ ]"}function ti(n,t,o,s,i){var V,C,Oe,Q,F,se,J,Ie,v,A,z,R,T,E;const a=[],{config:r,legacyFull:c}=ai(i),m=n.specializationId?o.specById.get(n.specializationId)??null:null,k=Ht(s),d=on(((V=i==null?void 0:i.snapshotMeta)==null?void 0:V.capturedAt)||new Date().toISOString()),h=W(t.meta.ruleset||"Siralim Ultimate 2.0"),p=new Set(r.sections),u=N=>p.has(N),x=(i==null?void 0:i.guide)??qt(n,t,o),ae=is(x),_=new Set(((C=i==null?void 0:i.progress)==null?void 0:C.steps)??[]),w=new Set(((Oe=i==null?void 0:i.progress)==null?void 0:Oe.shop)??[]),ce=!!r.detail.printTicks;a.push(`# ${I(n.name||"Untitled build")}`,""),a.push(`- **Ruleset:** ${h} (2.0 only)`),a.push(`- **Data snapshot:** ${W(t.meta.snapshot)} · game build ${W(t.meta.steamBuildId||"unknown")}`),a.push(`- **Specialization:** ${m?`${I(m.name)} (${I(m.abbreviation)})${m.isChallenge?" · Challenge":""}${m.isNew2_0?" · New in 2.0":""}`:n.specializationId?"unknown entry":"none chosen"}`),a.push(`- **Updated:** ${W(on(n.updatedAt))}`),(Q=i==null?void 0:i.snapshotMeta)!=null&&Q.capturedAt&&(a.push(`- **Snapshot captured:** ${W(on(i.snapshotMeta.capturedAt))} · source build updated ${W(on(i.snapshotMeta.buildUpdatedAt||n.updatedAt))}`),a.push(`- **Playbook preset:** ${i.snapshotMeta.preset??r.preset} · ${i.snapshotMeta.pageSize??r.pageSize} · ${i.snapshotMeta.margins??r.margins} margins · ${i.snapshotMeta.colorMode??r.colorMode} · assumptions ${i.snapshotMeta.assumptions??r.assumptions}`)),a.push(`- **Generated:** ${d}`),a.push(`- **Legality:** ${k.error} error${k.error===1?"":"s"} · ${k.warning} warning${k.warning===1?"":"s"}${k.info?` · ${k.info} info`:""}`),a.push("","> Legality is checked against the 2.0 snapshot rules and data. Combat numbers come from the deterministic Siralim Atlas simulator; modeled coverage and assumptions are noted in the Simulator summary.","");const H=as(n,t,x.origin),ze=Cn(x.origin),ne=Da(n.notes),je=()=>{if(s.length===0){a.push("No legality issues.","");return}for(const N of s){const j=N.severity==="error"?"Error":N.severity==="warning"?"Warning":"Info";a.push(`- **${j}:** ${W(N.message)}`)}a.push("")},de=()=>{if(!H.isShared)return;a.push(`**Where this build comes from:** ${I(ts(x.origin))}${H.isEdited?` — **${I(H.badgeLabel??"locally edited")}**`:""}.`),H.isEdited&&H.record&&a.push(`- Original approved shared build: ${I(H.record.name)}${H.record.slug?` (#/shared/${encodeURIComponent(H.record.slug)})`:""}`);const N=[];x.origin.sourceUrl&&N.push(`[Source](${x.origin.sourceUrl})`),x.origin.plannerUrl&&N.push(`[Planner link](${x.origin.plannerUrl})`),N.length&&a.push(`- Provenance links: ${N.join(" · ")}`);const j=u("commentary")?ss(ze,3):ze;for(const g of j)a.push(`- **${I(g.label)}:** ${I(g.text)}`);a.push("")},$e=()=>{const N=n.macros??[];if(N.length!==0){a.push("### Macros",""),a.push("_Planning reference — recreate these lines in the in-game Macro Editor. Atlas does not run macros._","");for(const j of N){if(a.push(`#### ${W(j.name)||Zn.title.text} (${j.lines.length} / ${Ra} lines)`,""),j.lines.length===0){a.push(`- ${W(Zn.emptyMacro.text)}`,"");continue}j.lines.forEach((g,f)=>{const $=Xt(g,{data:t,index:o}),b=$.complete?"":` _(needs ${$.missing.join(", ")})_`;a.push(`${f+1}. ${$.text}${b}`)}),a.push("")}}},Ne=()=>{a.push("## Party & team at a glance","");const N=n.party.map((P,Z)=>({slot:P,i:Z})).filter(({slot:P})=>!gn(P)),j=n.party.map((P,Z)=>({slot:P,i:Z})).filter(({slot:P})=>gn(P));if(N.length===0)a.push("No creatures or gear planned in the six party slots yet.","");else{a.push("| Slot | Creature + fusion | Artifact | Trait / Nether | Relic |","|---|---|---|---|---|");for(const{slot:P,i:Z}of N){const be=P.creatureId?o.creatureById.get(P.creatureId)??null:null,xe=P.fusionId?o.creatureById.get(P.fusionId)??null:null,Re=P.artifactTraitId?o.traitById.get(P.artifactTraitId):null,Ee=P.nether.enabled?P.nether.traitIds.filter(Boolean).map(ye=>{var oe;return((oe=o.traitById.get(ye))==null?void 0:oe.name)??""}).filter(Boolean):[],G=P.artifact.typeId?o.artifactTypeById.get(P.artifact.typeId):null,ee=G||P.artifact.tier>1?`${(G==null?void 0:G.name)??"Artifact"} T${P.artifact.tier}${P.artifact.extraUpgrade?"+":""}`:"—",le=[Re==null?void 0:Re.name,Ee.length?`Nether: ${Ee.join(", ")}`:""].filter(Boolean).join(" · "),fe=n.relics.find(ye=>ye.bearer===Z&&ye.relicId),Be=fe!=null&&fe.relicId?o.relicById.get(fe.relicId):null;a.push(`| ${Z+1} | ${Ge(be?`${be.name}${xe?` + ${xe.name}`:""}`:"empty")} | ${Ge(ee)} | ${Ge(le||"—")} | ${Ge((Be==null?void 0:Be.name)??"—")} |`)}a.push(""),j.length>0&&a.push(`_Empty slots (${j.length} of 6): ${j.map(({i:P})=>`Slot ${P+1}`).join(", ")}._`,"")}const{spent:g}=Sn(n,t),f=bn(n,t).map(({perk:P,rank:Z,orderIndex:be})=>`#${be+1} ${P.name} ${Z}/${P.ranks}`),$=n.anointments.map(P=>{var Z;return((Z=o.perkById.get(P))==null?void 0:Z.name)??P}),b=n.relics.filter(P=>P.relicId).map(P=>{var Z;return`${((Z=o.relicById.get(P.relicId))==null?void 0:Z.name)??"?"} (rank ${P.rank})`}),S=Object.entries(n.cardTargets).filter(([,P])=>P>0).map(([P,Z])=>{var be;return`${((be=o.cardById.get(P))==null?void 0:be.family)??P} T${Z}`}).join(", "),O=Object.entries(n.guildTargets).filter(([,P])=>P>0).map(([P,Z])=>{var be;return`${((be=t.reference.guilds.find(xe=>xe.id===P))==null?void 0:be.name)??P} rank ${Z}`}).join(", ");a.push(`- **Specialization:** ${m?I(m.name):"Any specialization"}`),a.push(`- **Perks:** ${f.length?`${f.length} chosen · ${we(g)} pts · ${I(f.join(", "))}`:"none"}`),a.push(`- **Anointments:** ${$.length?I($.join(", ")):"none"}`),a.push(`- **Relics:** ${b.length?I(b.join(", ")):"none"}`),a.push(`- **Card targets:** ${S?I(S):"none"}`),a.push(`- **Guild targets:** ${O?I(O):"none"}`,"")};let Y=!1;const he=r.sections.indexOf("summary"),B=r.sections.indexOf("overview"),L=[he,B].filter(N=>N>=0).sort((N,j)=>N-j)[0]??-1,te=()=>{if(Y)return;Y=!0;const N=u("summary"),j=u("overview");!N&&!j||(a.push("## Summary & piloting",""),N&&(a.push("### Legality",""),je(),a.push("### Summary & pilot notes",""),de(),H.isShared||a.push("Custom build, using gameplay data from the installed 2.0 game files and the Siralim Wiki.","")),j&&Ne())};for(let N=0;N<r.sections.length;N+=1){const j=r.sections[N];if(j==="summary"||j==="overview"){N===L&&te();continue}if(u(j)){if(j==="slots"){a.push("## Party slots","");const g=n.party.map(($,b)=>({slot:$,i:b})).filter(({slot:$})=>!gn($)),f=n.party.map(($,b)=>({slot:$,i:b})).filter(({slot:$})=>gn($)).map(({i:$})=>$+1);g.length===0&&a.push("No creatures or gear planned in any of the 6 party slots yet.","");for(const{slot:$,i:b}of g)a.push(...ni($,b,t,o,n,r.detail.slots));g.length>0&&f.length>0&&a.push(`_Empty slots (${f.length} of 6): ${f.map($=>`Slot ${$}`).join(", ")}._`,"")}if(j==="team"){if(a.push("## Team & rules",""),r.detail.slots==="compact"&&r.preset==="compact"){a.push("### Specialization",""),a.push(m?`- **Chosen:** ${I(m.name)} (${I(m.abbreviation)})${m.isChallenge?" · Challenge":""}`:n.specializationId?"- **Chosen:** unknown specialization entry.":"- **Chosen:** none chosen yet.","");const{spent:g}=Sn(n,t),f=bn(n,t);if(f.length){a.push(`### Perks (${we(g)} points)`,"");for(const{perk:S,rank:O,orderIndex:P}of f)a.push(`- **#${P+1} ${I(S.name)}** — ${O} / ${S.ranks} ranks · ${we(O*S.costPerRank)} pts`);a.push("")}if(n.anointments.length){const S=Wn(n,t);a.push(`### Anointments (${n.anointments.length} / ${S})`,"");for(const O of n.anointments){const P=o.perkById.get(O);a.push(`- **${P?I(P.name):"Unknown perk"}**${P?` (${I(P.specName)})`:""}`)}a.push("")}if(n.relics.some(S=>S.relicId)){a.push("### Relics","");for(const S of n.relics){if(!S.relicId)continue;const O=o.relicById.get(S.relicId);a.push(`- **${O?I(O.name):"Unknown relic"}** — rank ${S.rank}${S.bearer!=null?` · Slot ${S.bearer+1}`:""}${ue(n,zn(S.relicId)).trim()?` · Note: ${W(ue(n,zn(S.relicId)))}`:""}`)}a.push("")}const $=Object.entries(n.cardTargets).filter(([,S])=>S>0);if($.length){a.push("### Card targets","");for(const[S,O]of $){const P=ue(n,Jn(S));a.push(`- ${I(((F=o.cardById.get(S))==null?void 0:F.family)??S)} — Tier ${Fe(O)}${P.trim()?` · Note: ${W(P)}`:""}`)}a.push("")}const b=Object.entries(n.guildTargets).filter(([,S])=>S>0);if(b.length){a.push("### Guild targets","");for(const[S,O]of b){const P=ue(n,Yn(S));a.push(`- ${I(((se=t.reference.guilds.find(Z=>Z.id===S))==null?void 0:se.name)??S)} — rank ${O}${P.trim()?` · Note: ${W(P)}`:""}`)}a.push("")}$e()}else{if(a.push("### Specialization",""),m){const G=m.isNew2_0?"New in 2.0":m.isChallenge?"Challenge":m.starterAllowed?"Starter-eligible":"Advanced";a.push(`- **Chosen:** ${I(m.name)} (${I(m.abbreviation)}) — ${G}`),a.push(`- **Description:** ${W(m.description)}`),m.unlockText&&a.push(`- **Unlock:** ${W(m.unlockText)}`)}else n.specializationId?a.push("- **Chosen:** unknown specialization entry (not in this data snapshot)."):a.push("- **Chosen:** none chosen yet.");a.push("");const g=Aa(n,t),{spent:f}=Sn(n,t),$=bn(n,t);if(a.push(`### Perks — ${m?I(m.name):"no specialization"}`,""),a.push(`- **Perk points spent:** ${we(f)}${m?` across ${g.length} available ${m.name} perks`:""}`),a.push(`- **Rule note:** ${W(t.rules.teamRules.perkPointRule)}`,""),$.length===0)a.push(m?`No ${m.name} perks selected.`:"No specialization chosen, so no perks are active.","");else{a.push("| # | Perk | Ranks | Cost | Effect |","|---|---|---|---|---|");for(const{perk:G,rank:ee,orderIndex:le}of $){const fe=[G.ascension?"Ascension":null,G.anointmentEligible?"Anointment eligible":null].filter(Boolean).join("; ");a.push(`| ${le+1} | ${Ge(G.name)}${fe?` _(${Ge(fe)})_`:""} | ${ee} / ${G.ranks} | ${we(G.costPerRank)} × ${ee} = ${we(ee*G.costPerRank)} | ${Ge(G.text)} |`)}a.push("")}const b=Wn(n,t),S=t.rules.anointmentRules,O=[`base ${S.baseCap}`];Vn(n,t,"Highborn")&&O.push(`Highborn +${n.ascensionAllSpecs?S.royal.highbornAscensionExtra:S.royal.highbornExtra}`),Vn(n,t,"Master of All")&&O.push(`Master of All +${S.royal.masterOfAllExtra}`),a.push(`### Anointments (${n.anointments.length} / cap ${b})`,""),a.push(`Cap: ${O.join(" + ")} = ${b}.${(m==null?void 0:m.name)==="Royal"&&n.ascensionAllSpecs?" Royal Highborn ascension mode is on: all other non-challenge specializations are treated as ascended.":""}`,""),n.anointments.length>b&&a.push(`> **Legality:** ${n.anointments.length} Anointments are equipped, but the cap for this setup is ${b}.`,"");const P=new Set,Z=[];for(const G of n.anointments){const ee=o.perkById.get(G)??null;let le;ee?ee.anointmentEligible?P.has(G)&&(le="Duplicate selection"):le=ee.anointmentExcludedBy2_0?"Not eligible — excluded in 2.0":"Not eligible as an Anointment":le="Unknown perk entry",ee&&P.add(G),Z.push({perk:ee,flag:le})}if(Z.length===0)a.push("No Anointments equipped.","");else{a.push("| Anointment | Home specialization | Effect |","|---|---|---|");for(const{perk:G,flag:ee}of Z){const le=G?Ge(G.name):"Unknown perk";a.push(`| ${le}${ee?` — **${ee}**`:""} | ${G?Ge(G.specName):"—"} | ${G?Ge(G.text):"—"} |`)}a.push("")}a.push(`- **Where Anointments come from:** ${W(S.sources)}`),a.push(`- **Rule note:** ${W(S.sourceKind)}`,"");const be=t.rules.relicRules,xe=n.relics.reduce((G,ee)=>G+(ee.relicId?Xn(ee.rank,t).total:0),0);if(a.push(`### Relics (${n.relics.length} planned · ${we(xe)} Piety total)`,""),a.push(`Unlock cost ${we(be.unlockCostPiety)} Piety; upgrades follow ${W(be.upgradeCostFormula)}. ${W(be.attunement)}`,""),n.relics.length===0)a.push("No Relics planned.","");else for(const G of n.relics){const ee=G.relicId?o.relicById.get(G.relicId)??null:null;if(!ee){a.push(`#### ${G.relicId?"Unknown Relic":"Relic not chosen"} (rank ${G.rank})`,"","- The selected Relic is not in this data snapshot.","");continue}const le=Xn(G.rank,t);let fe;if(G.bearer==null)fe="Unattuned";else if(G.bearer<0||G.bearer>5)fe=`invalid bearer index ${G.bearer}`;else{const ke=n.party[G.bearer],K=ke!=null&&ke.creatureId?o.creatureById.get(ke.creatureId)??null:null;fe=`Slot ${G.bearer+1} — ${K?K.name:"Empty"}`}a.push(`#### ${I(ee.name)} — rank ${G.rank}`,""),a.push(`- **Title:** ${W(ee.title)} · **God:** ${W(ee.god)} · **Stat bonus:** ${W(ee.statBonus)} (+${be.statBonusPerRankPct}% per rank)`),a.push(`- **Bearer:** ${W(fe)}`),a.push(`- **Piety cost:** Awaken ${we(le.unlock)} + upgrades ${we(le.upgrades)} = ${we(le.total)} Piety`);const Be=[...ee.ranks].sort((ke,K)=>ke.rank-K.rank),ye=Be.filter(ke=>ke.rank<=G.rank),oe=Be.filter(ke=>ke.rank>G.rank);if(ye.length===0)a.push(`- **Unlocked rank effects:** none yet — the first unlocks at rank ${((J=Be[0])==null?void 0:J.rank)??10}.`);else{a.push("- **Unlocked rank effects:**");for(const ke of ye)a.push(`  - Rank ${ke.rank}: ${W(ke.text)}`)}oe.length>0&&a.push(`- **Later rank effects:** ${oe.length} locked (ranks ${oe[0].rank}–${oe[oe.length-1].rank}).`);const Ae=ue(n,zn(ee.id));Ae.trim()&&a.push(`- **Relic note:** ${W(Ae)}`),a.push("")}const Re=Object.entries(n.cardTargets).filter(([,G])=>G>0);if(a.push(`### Card targets${Re.length?` (${Re.length})`:""}`,""),Re.length===0)a.push("No card set targets.","");else{a.push("Card drops come from battles against that family's creatures; higher creature Knowledge improves drop odds. Card set bonuses are account-wide and can be toggled in the Cards menu.","");for(const[G,ee]of Re){const le=o.cardById.get(G);if(!le){a.push(`#### Unknown card set (target Tier ${Fe(ee)})`,"","- This card set is not in the current data snapshot.","");continue}a.push(`#### ${I(le.family)} cards — target Tier ${Fe(ee)}`,"");const fe=[...le.tiers].sort((ye,oe)=>ye.tier-oe.tier);for(const ye of fe){const oe=ye.tier<ee?"reached":ye.tier===ee?"target":"not reached";a.push(`- **Tier ${Fe(ye.tier)} — ${ye.required>0?`${ye.required} cards`:"card count unlisted"}** (${oe}): ${W(ye.text)}`)}const Be=ue(n,Jn(G));Be.trim()&&a.push(`- **Card note:** ${W(Be)}`),a.push("")}}const Ee=Object.entries(n.guildTargets).filter(([,G])=>G>0);if(a.push("### Guild targets",""),Ee.length===0)a.push("No Guild targets set.","");else{a.push("| Guild | Target rank | Currency | Bonuses |","|---|---|---|---|");for(const[G,ee]of Ee){const le=t.reference.guilds.find(fe=>fe.id===G);if(!le){a.push(`| Unknown guild (${Ge(G)}) | ${ee} | — | — |`);continue}a.push(`| ${Ge(le.name)} | ${ee} / 50 | ${Ge(le.currency)} | ${Ge(le.bonuses.join(", "))} |`)}a.push("");for(const[G,ee]of Ee){const le=t.reference.guilds.find(Be=>Be.id===G);if(!le)continue;const fe=ue(n,Yn(G));a.push(`- **${I(le.name)} (target rank ${ee}):** receptionist ${W(le.receptionist)} · unlock: ${W(le.unlock)}${fe.trim()?` · note: ${W(fe)}`:""}`)}a.push(""),a.push(`_${W(t.reference.guildNotes)}_`,""),a.push(`Guild reference: ${Ga} — ${Fa}`,"")}}$e()}if(j==="route")if(a.push("## Acquisition route",""),a.push('Follow in order; check steps off on screen. Printed boxes are blank unless "Print current ticks" is enabled.',""),x.phases.length===0)a.push("_No acquisition route steps for this build yet._","");else for(const g of x.phases){a.push(`### ${I(g.meta.title)} (${W(g.meta.band)})`,""),g.meta.summary&&a.push(W(g.meta.summary),"");for(const f of g.steps){const $=ae.steps.find(P=>P.phaseId===g.meta.id&&P.step===f),b=($==null?void 0:$.key)??`step:${g.meta.id}:${f.kind}:${f.id}`,S=[f.where,f.cost,f.gate].filter(Boolean).join(" · "),O=Ot(b,_,ce);a.push(`- ${O} **${I(f.title)}**${S?` — ${I(S)}`:""} <!-- step:${b} -->`)}a.push("")}if(j==="shopping")if(a.push("## Shopping list",""),a.push("Aggregated quantities, costs and places to buy everything the selected pieces require.",""),x.shopping.length===0)a.push("_No shopping items for this build yet._","");else for(const g of x.shopping){a.push(`### ${I(g.category)}`,"");for(const f of g.items){const $=os(g.category,f.id),b=Ot($,w,ce),S=[f.where,f.cost].filter(Boolean).join(" · "),O=(r.preset==="full"||r.detail.slots==="full")&&f.note?` — ${W(f.note)}`:"";a.push(`- ${b} **${I(f.name)}** ${I(f.qty)}${S?` — ${I(S)}`:""}${O} <!-- shop:${$} -->`)}a.push("")}if(j==="sources"&&r.detail.sources!=="off"){const g=ps(n,t,o),f=[...g.party.flatMap(S=>S.items),...g.team],$=r.detail.sources,b=f.filter(S=>S.claims.length===0).length;if(a.push("## Sources",""),$==="index"){const S=new Map;let O=1;for(const P of f)for(const Z of P.claims){const be=Gn(Z,t);S.has(be)||(S.set(be,O),O+=1)}a.push(`Citation index: ${O-1} unique citation${O-1===1?"":"s"} · ${b} of ${f.length} item${f.length===1?"":"s"} with unknown source.`,""),g.party.length===0&&a.push("_No party items planned yet._","");for(const P of g.party){a.push(`**Party — ${I(P.heading)}**`,"");for(const Z of P.items){a.push(`- **${I(Z.title)}**`);const be=Tn(Z.claims);if(be.length===0)a.push(`  - **Unknown** — ${xa}`);else for(const xe of be){const Re=Gn(xe,t),Ee=S.get(Re)??0;a.push(Ut(xe,t,Ee))}}a.push("")}if(g.team.length===0)a.push("_No team or rules items selected yet._","");else{a.push("**Team & rules**","");for(const P of g.team){a.push(`- **${I(P.title)}**`);const Z=Tn(P.claims);if(Z.length===0)a.push(`  - **Unknown** — ${xa}`);else for(const be of Z){const xe=Gn(be,t),Re=S.get(xe)??0;a.push(Ut(be,t,Re))}}a.push("")}}else{a.push(`Every selected piece and the claims recorded for it in the 2.0 snapshot. ${b} of ${f.length} item${f.length===1?"":"s"} have no recorded source.`,"");const S=O=>{for(const P of O){a.push(`### ${I(P.title)}`,"");const Z=Tn(P.claims);if(Z.length===0)a.push(`- **Unknown** — ${xa}`);else for(const be of Z)a.push(Gn(be,t));a.push("")}};g.party.length===0&&a.push("_No party items planned yet._","");for(const O of g.party)a.push(`**Party — ${I(O.heading)}**`,""),S(O.items);g.team.length===0?a.push("_No team or rules items selected yet._",""):(a.push("**Team & rules**",""),S(g.team))}}if(j==="commentary"&&ze.length>0){a.push("## Author commentary & macros","");for(const g of ze)a.push(`### ${I(g.label)}`,""),a.push(Zo(g.text),"")}if(j==="notes"){if(a.push("## Build notes & optimizer record",""),ne.localLines.length===0&&ne.optimizerLines.length===0&&a.push("_No local build notes or optimizer record saved for this build._",""),ne.localLines.length>0){a.push("### Local build notes","");for(const g of ne.localLines)a.push(g,"")}if(ne.optimizerLines.length>0){a.push("### Optimizer record","");for(const g of ne.optimizerLines)a.push(`- ${I(g)}`);a.push("")}}if(j==="pilot"){if(a.push("## Pilot notes",""),Cn(x.origin).length>0){a.push("### Shared piloting notes","");for(const g of Cn(x.origin))a.push(`- **${I(g.label)}:** ${I(g.text)}`);a.push("")}if(ne.localLines.length>0){a.push("### Custom pilot notes (build notes)","");for(const g of ne.localLines)a.push(g,"")}else a.push("_No custom pilot notes saved in the build notes field._","")}if(j==="numbers"){const g=(i==null?void 0:i.simResult)??null;if(!g)a.push("## Simulator summary",""),a.push("_No simulator result was available when this export was generated._","");else{const f=(i==null?void 0:i.simOptions)??g.options,$=Kt(f,t,o),b=g.expected;Qn($);const S=b.waves!=null||b.clearTurns!=null,O=S||$.objective!=="clear"?$:{...$,kind:"fallback-dummy",objective:"dummy"},P=Qn(O),Z=S?b.waves??1:0,be=S?b.wavesCleared??(b.clearTurns!=null?Z:0):0,xe=b.clearTurns??b.ttkTurns,Re=[(Ie=f.baseline)!=null&&Ie.guildBonuses?"Guild bonuses":null,(v=f.baseline)!=null&&v.mastery?"Max Mastery":null,(A=f.baseline)!=null&&A.knowledge?"Knowledge rank C":null,(z=f.baseline)!=null&&z.personality?"Optimal Personality":null].filter(Boolean).join(", ")||"Neutral baselines",Ee=Wt(O.objectiveMode??f.objective),G=O.objective==="dummy"?"training dummy (no enemy turns)":Jt(Ee,O.survivalTurns??f.survivalTurns),ee=_n(f.instability??0),le=Sa(f.difficulty??0),fe=f.gearMode==="max"?"max gear":"benchmark gear (T50 normal Artifact with all stat/trick slots, max Spell Gems, no Relics/cards/Guilds/Nether)",Be=[`Scenario: ${P.label} (${O.kind})`,`Objective: ${G}${S?` (clear all ${Z} wave${Z===1?"":"s"})`:""}`,`Horizon: ${f.horizon} turns`,`Gear: ${fe}`,`Baselines: ${Re}`,`Ally Lv ${O.allyLevel} vs Enemy Lv ${O.enemyLevel}`,`RD ${O.realmDepth}`,`Difficulty: ${le}`,`Realm Instability: ${ee.level===0?"0 / 5 (Off)":`${ee.level} / 5`}`,`Captured: ${d}`];a.push("## Simulator summary",""),a.push(`- ${Be.map(K=>`**${K.split(":")[0]}:** ${K.slice(K.indexOf(":")+1).trim()}`).join(" · ")}`,""),ee.level>0&&a.push(`- **Instability modeling:** ${I(ee.summary)}`,""),S?(a.push(`- **Damage to clear:** ${we(b.totalDamage)} (bounds ${we(g.worst.totalDamage)} – ${we(g.best.totalDamage)} · target HP ${we(b.targetHp)} / total ${we(b.encounterHp??b.targetHp)})`),a.push(`- **Turns to clear:** ${xe!=null?`${xe} turn${xe===1?"":"s"}`:"Not cleared in horizon"} (${be}/${Z} wave${Z===1?"":"s"} cleared · ${we(b.enemyHpRemainingPct)}% enemy HP left)`)):(a.push(`- **Expected damage:** ${we(b.totalDamage)} (bounds ${we(g.worst.totalDamage)} – ${we(g.best.totalDamage)})`),a.push(`- **Time to kill:** ${b.ttkTurns!=null?`${b.ttkTurns} turn${b.ttkTurns===1?"":"s"}`:"Not in horizon"} · target HP ${we(b.targetHp)}`)),a.push(`- **Team HP left:** ${b.teamHpRemainingPct}% · took ${we(b.damageTaken)} · ${b.deaths} death${b.deaths===1?"":"s"}`),a.push(`- **Consistency:** ${Math.round(g.worst.totalDamage/Math.max(1,b.totalDamage)*100)}% floor vs expected`),a.push(`- **Modeled coverage:** ${((R=g.coverage)==null?void 0:R.pct)??0}% (${((T=g.coverage)==null?void 0:T.modeled)??0}/${((E=g.coverage)==null?void 0:E.total)??0} effects)`,"");const ye=Array.isArray(b.breakdown)?b.breakdown.slice(0,8):[];if(ye.length){a.push("### Damage by source","");for(const K of ye)a.push(`- **${I(K.source)}** — ${we(K.amount)} · ${K.pct}%`);a.push("")}Array.isArray(b.perTurn)&&b.perTurn.length&&(a.push("### Per-turn results",""),a.push(`| Turn |${Z>1?" Wave |":""} Damage | Damage taken | Enemy HP | Team HP |`,`|---|${Z>1?"---|":""}---|---|---|---|`),b.perTurn.forEach((K,ve)=>{const Ue=Z>1?` W${ve+1} |`:"";a.push(`| ${K.turn} |${Ue} ${we(K.damage)} | ${we(K.damageTaken)} | ${K.enemyHpRemainingPct}% | ${K.teamHpRemainingPct}% |`)}),a.push(""));const oe=ns(g),Ae=r.detail.coverage;if((()=>{var ve,Ue,Je,Ye,D,X,pe;const K=((ve=g.coverage)==null?void 0:ve.ignored)??[];if(a.push(Ae==="brief"?"### Coverage":"### Coverage & unmodeled",""),Ae==="brief"){a.push(`- **Player effects:** ${((Ue=g.coverage)==null?void 0:Ue.modeled)??0}/${((Je=g.coverage)==null?void 0:Je.total)??0} modeled (${((Ye=g.coverage)==null?void 0:Ye.pct)??0}%)${K.length?` · unmodeled: ${I(K.slice(0,6).join(", "))}${K.length>6?` (+${K.length-6} more)`:""}`:""}`);const ie=g.enemyCoverage;ie&&(ie.total>0||ie.ignored.length>0)&&a.push(`- **Enemy effects:** ${ie.pct}% modeled (${ie.modeled}/${ie.total})${ie.ignored.length?` · unmodeled: ${I(ie.ignored.slice(0,4).join(", "))}${ie.ignored.length>4?` (+${ie.ignored.length-4} more)`:""}`:""}`),($.warnings.length||oe.warnings.length)&&a.push(`- **Scenario warnings:** ${I([...new Set([...$.warnings,...oe.warnings])].slice(0,3).join(" · "))}`)}else{a.push(`- **Player effects:** ${((D=g.coverage)==null?void 0:D.modeled)??0}/${((X=g.coverage)==null?void 0:X.total)??0} modeled (${((pe=g.coverage)==null?void 0:pe.pct)??0}%)${K.length?` · unmodeled: ${I(K.join(", "))}`:""}`);const ie=g.enemyCoverage;ie&&a.push(`- **Enemy effects:** ${ie.pct}% modeled (${ie.modeled}/${ie.total})${ie.ignored.length?` · unmodeled: ${I(ie.ignored.join(", "))}`:""}`);const Ze=[...new Set([...$.warnings,...oe.warnings])];if(Ze.length)for(const He of Ze)a.push(`- **Scenario warning:** ${I(He)}`);const q=[...new Set([...$.unmodeled,...oe.unmodeled])];if(q.length)for(const He of q)a.push(`- **Scenario unmodeled:** ${I(He)}`)}a.push("")})(),r.assumptions==="summary"){a.push("### Modeled formulas & assumptions (summary)","");for(const K of oe.summary)a.push(`- ${I(K)}`);a.push("")}else if(r.assumptions==="full"){a.push("### Modeled formulas & assumptions (full appendix)","");for(const K of oe.full){a.push(`#### ${I(K.label)}`,"");for(const ve of K.entries){const Ue=es[ve.confidence]??Me(na(ve.confidence));a.push(`- **${I(ve.headline||ve.text)}**${ve.headline&&ve.headline!==ve.text?` — ${I(ve.text)}`:""} _(${I(Ue)}; ${I(ve.source)})_`)}a.push("")}if(oe.extras.length){a.push("#### Additional simulation notes","");for(const K of oe.extras)a.push(`- ${I(K)}`);a.push("")}}if(r.detail.turnLog&&Array.isArray(b.log)&&b.log.length>0){a.push("### Full turn log","");for(const K of b.log)a.push(`- ${I(K)}`);a.push("")}}}}}return c&&!Y&&te(),`${a.join(`
`).replace(/\n{3,}/g,`

`).trimEnd()}
`}function _a(n,t,o="text/plain"){const s=new Blob([t],{type:o}),i=URL.createObjectURL(s),a=document.createElement("a");a.href=i,a.download=n,a.style.display="none",document.body.appendChild(a),a.click(),a.remove(),URL.revokeObjectURL(i)}function Ha(n){return n.name.replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").toLowerCase()||"siralim-build"}function si(n,t,o,s=new Date().toISOString()){return{format:"siralim-atlas-playbook-json",version:1,exportedAt:s,snapshot:o??null,playbookConfig:t,build:n}}function oi(n,t,o){const s=Ha(n),i=si(n,t,o);_a(`${s}.playbook.json`,JSON.stringify(i,null,2),"application/json")}function ii(n,t){_a(`${Ha(n)}.playbook.md`,t,"text/markdown;charset=utf-8")}function ri(n,t){_a(`${Ha(n)}.playbook.html`,t,"text/html;charset=utf-8")}const ya=1e-6,li=74;function ka(n,t=li){let o=t;return n.pageSize==="letter"&&(o*=.93),n.margins==="narrow"&&(o*=1.05),Math.round(o*100)/100}function pi(n,t,o){let s=0;for(let i=t;i<o;i+=1)s+=n[i]??0;return s}function va(n,t){const o=Math.max(1,t),s=[],i={current:null,remaining:o,pageInSection:0};for(const r of n){const c=r.blocks.filter(p=>p.kind==="atomic"||p.rowUnits.length>0);if(c.length===0)continue;i.current=null,i.remaining=o,i.pageInSection=0;const m=()=>{i.current&&i.current.blocks.length>0&&s.push(i.current),i.current=null,i.remaining=o},k=()=>{i.pageInSection+=1;const p={key:`${r.sectionId}-${i.pageInSection}`,sectionId:r.sectionId,kind:r.kind,pageInSection:i.pageInSection,continued:i.pageInSection>1,blocks:[]};return i.current=p,i.remaining=o,p},d=()=>i.current??k(),h=()=>i.current;for(let p=0;p<c.length;p+=1){const u=c[p],x=h();if(u.breakBefore&&x&&x.blocks.length>0&&m(),u.kind==="atomic"){const H=h();H&&H.blocks.length>0&&u.units>i.remaining+ya&&m();const ze=d();ze.blocks.push({blockId:u.id,continued:!1,startsPage:ze.blocks.length===0}),i.remaining-=u.units;continue}const ae=u.rowUnits,_=ae.length;let w=0,ce=!1;for(;w<_;){let H=h()??k();if(H.blocks.length>0){const $e=Math.max(1,Math.min(u.minRows??1,_-w));u.headerUnits+pi(ae,w,w+$e)>i.remaining+ya&&(m(),H=k())}const ne=H.blocks.length===0?o-u.headerUnits:i.remaining-u.headerUnits,je=w;let de=0;for(;w<_;){const $e=ae[w];if(w===je){de+=$e,w+=1;continue}if(de+$e>ne+ya)break;de+=$e,w+=1}H.blocks.push({blockId:u.id,rowStart:je,rowEnd:w,continued:ce,startsPage:H.blocks.length===0}),i.remaining-=u.headerUnits+de,ce=!0,w<_&&m()}}m()}const a=[];return s.forEach((r,c)=>{const m=c+1,k=a[a.length-1];if(k&&k.sectionId===r.sectionId){k.endPage=m,k.pageCount+=1;return}const d=n.find(h=>h.sectionId===r.sectionId);a.push({sectionId:r.sectionId,label:(d==null?void 0:d.tocLabel)??r.sectionId,page:m,endPage:m,pageCount:1})}),{pages:s,toc:a}}function ci(n,t,o){return o<=1?n:`${n} (${t}/${o})`}function di(n,t=480){const o=String(n??"").replace(/\r\n?/g,`
`).trim();if(!o)return[];const s=Math.max(80,Math.floor(t)),i=[];for(const a of o.split(/\n{2,}/)){let r=a.trim();if(r){for(;r.length>s;){let c=r.lastIndexOf(`
`,s);c<s*.4&&(c=r.lastIndexOf(" ",s)),c<s*.4&&(c=s);const m=r.slice(0,c).trim();m&&i.push(m),r=r.slice(c).trim()}r&&i.push(r)}}return i.length>0?i:[o]}function wa(n,t){const o=n.replace(/\s+/g," ").trim();return o?Math.max(1,Math.ceil(o.length/Math.max(20,t))):0}function mi(n,t={}){const o=new Set(t.fullWidthKeys??["setup","turnOrder","macros"]),s=t.maxChars??480,i=[],a=m=>{i.push({kind:"full",items:[m],units:1.1+wa(m.text,100)*.62})},r=m=>{const k=m.length===1?1.1+wa(m[0].text,100)*.62:1.1+Math.max(...m.map(d=>wa(d.text,48)))*.62;i.push({kind:"pair",items:m,units:k})};let c=null;for(const m of n){const k=di(m.text,s);if(k.length===0)continue;if(o.has(m.key)||k.length>1){c&&(r([c]),c=null),k.forEach((h,p)=>{a({key:`${m.key}-${p+1}`,noteKey:m.key,label:m.label,text:h,continued:p>0})});continue}const d={key:`${m.key}-1`,noteKey:m.key,label:m.label,text:k[0],continued:!1};c?(r([c,d]),c=null):c=d}return c&&r([c]),{rows:i,rowUnits:i.map(m=>m.units)}}const hi=[{id:"html",label:"HTML",description:"Standalone printable sheet with inline styles.",extension:".playbook.html",actionLabel:"Download HTML"},{id:"markdown",label:"Markdown",description:"Portable Markdown for notes, forums or printing.",extension:".playbook.md",actionLabel:"Download Markdown"},{id:"playbook-bundle",label:"Playbook bundle",description:"Build plus Playbook config and snapshot.",extension:".playbook.json",actionLabel:"Download bundle"}];function $n(n){return String(n??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function Ta(n){return n==="letter"}function ui(n,t){const o=Ta(n),s=o?"8.5in":"210mm",i=o?"11in":"297mm",a=t==="narrow"?"9mm":"12mm";return[`@page { size: ${o?"letter":"A4"} portrait; margin: 0; }`,`.playbook-page.pb-standalone { --pb-paper-w: ${s}; --pb-paper-h: ${i}; --pb-pad-x: ${a}; --pb-pad-y: ${a}; background: #fff; color: #1f1b17; min-height: 0; }`,".playbook-page.pb-standalone .plan-sheet-wrap { max-width: none; margin: 0; padding: 0; }",`.playbook-page.pb-standalone .plan-doc.plan-page-sheet { width: ${s}; min-height: ${i}; height: auto; max-height: none; overflow: visible; padding: ${a} ${a}; margin: 0 auto; box-shadow: none; border: 0; border-radius: 0; }`,"@media print { .playbook-page.pb-standalone .plan-doc.plan-page-sheet { margin: 0 !important; break-after: page; page-break-after: always; } .playbook-page.pb-standalone .plan-doc.plan-page-sheet:last-of-type { break-after: auto; page-break-after: auto; } }",".playbook-page.pb-standalone .sprite img { display: none; }",".playbook-page.pb-standalone .sprite::after { content: '✦'; font-size: 0.9em; color: #7d5e22; }",".playbook-page.pb-standalone .pb-sheet-toggle, .playbook-page.pb-standalone .pb-screen-only, .playbook-page.pb-standalone .pb-notes-editor { display: none !important; }",".pb-sheet.pb-page { break-after: page; }"].join(`
`)}function gi(n){const t=["playbook-page","pb-standalone",Ta(n.pageSize)?"pb-letter":"pb-a4",n.margins==="narrow"?"pb-narrow":"pb-margins-standard",n.colorMode==="ink"?"pb-ink":"pb-color",n.printTicks?"is-print-ticks":""].filter(Boolean).join(" "),o=[n.capturedAt?`<meta name="playbook-snapshot-captured" content="${$n(n.capturedAt)}">`:"",n.buildUpdatedAt?`<meta name="playbook-build-updated" content="${$n(n.buildUpdatedAt)}">`:"",`<meta name="playbook-page-size" content="${Ta(n.pageSize)?"letter":"a4"}">`,`<meta name="playbook-margins" content="${$n(n.margins)}">`,`<meta name="playbook-style" content="${$n(n.colorMode)}">`].filter(Boolean).join(`
`),s=[':root { --font-sans: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif; --font-display: "Cinzel", Georgia, "Times New Roman", serif; --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }',"html, body { margin: 0; padding: 0; background: #e9e4d9; }","body { font-family: var(--font-sans); }","@media print { html, body { background: #fff !important; } }",".playbook-page.pb-standalone { padding: 0; }",".pb-screen-only { display: none !important; }"].join(`
`),i=ui(n.pageSize,n.margins),a=n.bodyHtml.replace(/<img\b[^>]*>/gi,"");return`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${$n(n.title)}</title>
${o}
<style>
${s}
${n.css}
${i}
</style>
</head>
<body>
<div class="${t}">
${a}
</div>
</body>
</html>
`}function us(n){const t=n.artifact;return!!t.typeId||t.tier!==1||t.extraUpgrade||t.spellSlotId!=null||t.statSlots.some(Boolean)||t.trickSlots.some(Boolean)||n.artifactTraitId!=null}function gs(n){const t=n.nether;return t.enabled||t.rarity!==0||t.traitIds.some(Boolean)||t.spellIds.some(Boolean)||t.extraGemSlots!==0||!!t.note.trim()}function bi(n){return n.gems.some(t=>t.spellId!=null||t.tier!==1||t.propertyIds.some(Boolean))}function fi(n){return n.meta.sourceRegistry??n.rules.sourceRegistry??n.rules.meta.sources??[]}function ja({label:n,name:t,text:o,warn:s,muted:i=!1}){return e.jsxs("div",{className:`plan-trait${i?" is-muted":""}`,children:[e.jsxs("div",{className:"plan-trait-head",children:[e.jsx("span",{className:"plan-trait-tag",children:n}),e.jsx("strong",{className:"plan-trait-name",children:t}),s&&e.jsx("span",{className:"mini-tag mini-red",children:s})]}),o&&e.jsx("p",{className:"plan-trait-text",children:o})]})}function xi({slot:n,slotIndex:t,build:o,data:s,index:i}){const a=n.creatureId?i.creatureById.get(n.creatureId)??null:null,r=n.fusionId?i.creatureById.get(n.fusionId)??null:null,c=Pn(n,i)||"",m=oa(n,i),k=m?i.traitById.get(m)??null:null,d=ta(n,i),h=d?i.traitById.get(d)??null:null,p=n.artifactTraitId?i.traitById.get(n.artifactTraitId)??null:null,u=aa(s,n.personality),x=sa(s),ae=x.statSlotTiers,_=x.trickSlotTiers,w=n.artifact,ce=w.typeId?i.artifactTypeById.get(w.typeId)??null:null,H=w.spellSlotId?i.spellById.get(w.spellSlotId)??null:null,ze=us(n),ne=Yt(w.tier,w.extraUpgrade,s),je=n.nether,de=je.traitIds.filter(F=>!!F),$e=je.spellIds.filter(F=>!!F),Ne=gs(n),Y=ut(w.tier,w.extraUpgrade,s),he=bi(n),B=Vt(n,s,i,o,t),L=(a==null?void 0:a.baseStats)??null,te=(r==null?void 0:r.baseStats)??null,V=Ua(n,i),C=!!(L&&te),Oe=[["Health","health"],["Attack","attack"],["Intelligence","intelligence"],["Defense","defense"],["Speed","speed"],["Total","total"]],Q=L?{Health:L.health,Attack:L.attack,Intelligence:L.intelligence,Defense:L.defense,Speed:L.speed,Total:L.total}:null;return e.jsxs("article",{className:"plan-slot","data-slot":t+1,"data-creature-name":(a==null?void 0:a.name)??"","data-fusion-name":(r==null?void 0:r.name)??"","data-creature-id":n.creatureId??"",tabIndex:0,children:[e.jsxs("div",{className:"plan-slot-head",children:[e.jsxs("div",{className:"plan-slot-no",children:["Slot ",t+1]}),a&&e.jsx(La,{name:a.name,sprite:a.sprite,klass:c||a.klass,size:"md"}),e.jsxs("div",{className:"plan-slot-id",children:[e.jsx("h3",{children:a?a.name:n.creatureId?"Unknown creature":"No creature chosen"}),a?e.jsxs("div",{className:"plan-slot-tags",children:[e.jsx(Hn,{klass:c||void 0}),r&&r.klass&&r.klass!==a.klass&&e.jsxs("span",{className:"mini-tag mini-gold",children:["class from fusion: ",r.name]}),e.jsxs("span",{children:[a.race," race"]}),e.jsx("span",{"aria-hidden":"true",children:"·"}),e.jsxs("span",{children:[a.family," family"]}),u&&e.jsxs("span",{className:"pb-personality",children:["Personality: ",u.name," (",Ma(u),")"]}),a.isNew2_0&&e.jsx("span",{className:"mini-tag mini-gold",children:"New in 2.0"})]}):n.creatureId?e.jsxs("p",{className:"plan-error-line",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," Creature id “",n.creatureId,"” is not in this data snapshot."]}):e.jsx("p",{className:"plan-muted-line",children:"No creature assigned to this slot yet."})]})]}),a&&(V?e.jsxs("div",{className:"pb-stat-block",children:[e.jsx("span",{className:"plan-label",children:C?"Fused base stats (effective)":"Base stats"}),e.jsx("dl",{className:"plan-stats","aria-label":`${a.name} ${C?"fused ":""}base stats`,children:Oe.map(([F,se])=>{const J=V[se],Ie=Q==null?void 0:Q[F];return e.jsxs("div",{className:F==="Total"?"is-total":void 0,children:[e.jsx("dt",{children:F}),e.jsx("dd",{children:C&&Ie!=null&&Ie!==J?e.jsxs(e.Fragment,{children:[e.jsx("span",{className:"pb-stat-base",children:ge(Ie)}),e.jsx("span",{className:"pb-stat-arrow","aria-hidden":"true",children:" → "}),e.jsx("strong",{children:ge(J)})]}):ge(J)})]},F)})})]}):e.jsx("p",{className:"plan-muted-line",children:"Base stats are not documented for this creature in the 2.0 snapshot."})),e.jsxs("div",{className:"plan-fusion",children:[e.jsx("span",{className:"plan-label",children:"Fusion partner"}),n.fusionId?r?e.jsxs("div",{className:"plan-fusion-body",children:[e.jsxs("div",{className:"plan-fusion-main",children:[e.jsx("strong",{children:r.name})," ",e.jsxs("span",{className:"plan-muted-inline",children:[r.klass," · ",r.race," race · ",r.family," family"]})]}),e.jsxs("div",{className:"plan-fusion-trait",children:[e.jsx("span",{className:"plan-trait-tag",children:"Fused trait"}),h?e.jsxs("span",{children:[e.jsx("strong",{children:h.name})," — ",h.text]}):r.traitName?e.jsx("span",{children:e.jsx("strong",{children:r.traitName})}):e.jsx("em",{children:"Unknown trait"})]})]}):e.jsxs("p",{className:"plan-error-line",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," Fusion partner id “",n.fusionId,"” is not in this data snapshot."]}):e.jsx("span",{className:"plan-muted-inline",children:"None planned — unfused."})]}),(m||n.artifactTraitId||de.length>0)&&e.jsxs("div",{className:"plan-traits",children:[m&&e.jsx(ja,{label:"Innate trait",name:k?k.name:"Unknown trait",text:k?k.text:"This trait is not in the current data snapshot.",warn:k?void 0:"Missing from snapshot"}),n.artifactTraitId&&e.jsx(ja,{label:"Artifact trait",name:p?p.name:"Unknown trait",text:p?p.text:"This trait is not in the current data snapshot.",warn:p&&w.tier<x.artifactTraitTier?`Needs Artifact tier ${x.artifactTraitTier}`:p?void 0:"Missing from snapshot"}),de.map((F,se)=>{const J=i.traitById.get(F);return e.jsx(ja,{label:"Nether Stone trait",name:J?J.name:"Unknown trait",text:J?J.text:"This trait is not in the current data snapshot.",warn:je.enabled?J?void 0:"Missing from snapshot":"Nether Slot not enabled"},`${F}-${se}`)})]}),e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h4",{children:"Artifact"}),ze&&e.jsxs("span",{className:"plan-panel-meta",children:[ce?ce.name:w.typeId?"Unknown type":"No type chosen"," · Tier ",w.tier,w.extraUpgrade?" + extra upgrade":""," · ",ge(ne.total)," Brimstone"]})]}),ze?e.jsxs(e.Fragment,{children:[ce?e.jsxs("p",{className:"plan-prose",children:[e.jsx("strong",{children:ce.name})," — base stat ",e.jsx("strong",{children:ce.stat})," · Spell Slot trigger: ",e.jsx("strong",{children:ce.trigger})," (",ce.proc,"% chance)",w.extraUpgrade?" · extra post-50 upgrade owned":"","."," ",e.jsx("span",{className:"plan-muted-inline",children:ce.note})]}):w.typeId?e.jsxs("p",{className:"plan-error-line",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," Unknown Artifact type entry (",w.typeId,")."]}):e.jsxs("p",{className:"plan-warn-line",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," No Artifact type chosen, so the base stat and Spell Slot trigger are undefined."]}),e.jsxs("p",{className:"plan-cost-line",children:["Cost: ",e.jsxs("strong",{children:[ge(ne.total)," Brimstone"]})," ",e.jsxs("span",{className:"plan-muted-inline",children:["(",ge(ne.tierCost)," craft + tier upgrades",ne.extraUpgrade?` + ${ge(ne.extraUpgrade)} extra upgrade`:"",")"]})]}),w.extraUpgrade&&!ut(w.tier,w.extraUpgrade,s)&&e.jsxs("p",{className:"plan-error-line",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," The extra upgrade requires Artifact tier ",x.netherTier," (currently tier ",w.tier,")."]}),e.jsxs("div",{className:"plan-mat-list",children:[w.statSlots.map((F,se)=>{const J=F?i.artModById.get(F)??null:null,Ie=ae[se]??ae[ae.length-1]??3,v=!gt({tier:Ie,requiresExtraUpgrade:!1},w.tier,w.extraUpgrade);return e.jsxs("div",{className:`plan-mat${F?"":" is-empty"}${F&&v?" is-locked":""}`,children:[e.jsxs("span",{className:"plan-mat-slot",children:["Stat Slot ",Fe(se+1)," ",e.jsxs("em",{children:["tier ",Ie]})]}),F?J?e.jsxs("div",{className:"plan-mat-body",children:[e.jsxs("div",{className:"plan-mat-main",children:[e.jsx("strong",{children:J.name})," ",e.jsxs("span",{className:"plan-muted-inline",children:["material: ",J.materialName]})]}),J.text&&e.jsx("p",{className:"plan-mat-text",children:J.text}),v&&e.jsxs("span",{className:"mini-tag mini-red",children:["Locked below tier ",Ie]})]}):e.jsx("span",{className:"plan-error-line",children:"Unknown material entry"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})]},`stat-${se}`)}),w.trickSlots.map((F,se)=>{const J=F?i.artModById.get(F)??null:null,Ie=_[se]??_[_.length-1]??5,v=!gt({tier:Ie,requiresExtraUpgrade:!1},w.tier,w.extraUpgrade);return e.jsxs("div",{className:`plan-mat${F?"":" is-empty"}${F&&v?" is-locked":""}`,children:[e.jsxs("span",{className:"plan-mat-slot",children:["Trick Slot ",Fe(se+1)," ",e.jsxs("em",{children:["tier ",Ie]})]}),F?J?e.jsxs("div",{className:"plan-mat-body",children:[e.jsxs("div",{className:"plan-mat-main",children:[e.jsx("strong",{children:J.name})," ",e.jsxs("span",{className:"plan-muted-inline",children:["material: ",J.materialName]})]}),J.text&&e.jsx("p",{className:"plan-mat-text",children:J.text}),v&&e.jsxs("span",{className:"mini-tag mini-red",children:["Locked below tier ",Ie]})]}):e.jsx("span",{className:"plan-error-line",children:"Unknown material entry"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})]},`trick-${se}`)}),e.jsxs("div",{className:`plan-mat${n.artifactTraitId?"":" is-empty"}${n.artifactTraitId&&w.tier<x.artifactTraitTier?" is-locked":""}`,children:[e.jsxs("span",{className:"plan-mat-slot",children:["Trait Slot ",e.jsxs("em",{children:["tier ",x.artifactTraitTier]})]}),n.artifactTraitId?p?e.jsxs("div",{className:"plan-mat-body",children:[e.jsxs("div",{className:"plan-mat-main",children:[e.jsx("strong",{children:p.name})," ",e.jsxs("span",{className:"plan-muted-inline",children:["trait material: ",p.materialName]})]}),w.tier<x.artifactTraitTier&&e.jsxs("span",{className:"mini-tag mini-red",children:["Locked below tier ",x.artifactTraitTier]})]}):e.jsx("span",{className:"plan-error-line",children:"Unknown trait entry"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})]}),e.jsxs("div",{className:`plan-mat${w.spellSlotId?"":" is-empty"}${w.spellSlotId&&w.tier<x.artifactSpellTier?" is-locked":""}`,children:[e.jsxs("span",{className:"plan-mat-slot",children:["Spell Slot ",e.jsxs("em",{children:["tier ",x.artifactSpellTier]})]}),w.spellSlotId?H?e.jsxs("div",{className:"plan-mat-body",children:[e.jsxs("div",{className:"plan-mat-main",children:[e.jsx("strong",{children:H.name})," ",e.jsx(Hn,{klass:H.klass,muted:!0})," ",e.jsx("span",{className:"plan-muted-inline",children:H.charges!=null?`${H.charges} charges`:"charges —"})]}),e.jsx("p",{className:"plan-mat-text",children:H.text}),w.tier<x.artifactSpellTier&&e.jsxs("span",{className:"mini-tag mini-red",children:["Locked below tier ",x.artifactSpellTier]})]}):e.jsx("span",{className:"plan-error-line",children:"Unknown spell entry"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})]})]})]}):e.jsx("p",{className:"plan-none",children:"No Artifact planned."})]}),Ne&&e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h4",{children:"Nether Stone blueprint"}),e.jsxs("span",{className:`plan-panel-meta${je.enabled?"":" is-warn"}`,children:[je.enabled?"Nether Slot enabled":"Nether Slot not enabled",Y?"":` · needs Artifact tier ${x.netherTier}${x.netherRequiresExtraUpgrade?" + extra upgrade":""}`]})]}),e.jsxs("dl",{className:"plan-kv-list",children:[e.jsxs("div",{children:[e.jsx("dt",{children:"Rarity budget"}),e.jsx("dd",{children:ge(je.rarity)})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Traits"}),e.jsx("dd",{children:de.length?de.map(F=>{var se;return((se=i.traitById.get(F))==null?void 0:se.name)??"Unknown trait"}).join(", "):"None"})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Spells"}),e.jsx("dd",{children:$e.length?$e.map(F=>{var se;return((se=i.spellById.get(F))==null?void 0:se.name)??"Unknown spell"}).join(", "):"None"})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Extra Spell Gem slots"}),e.jsx("dd",{children:je.extraGemSlots})]}),(ue(o,Pe("nether",t))||je.note).trim()&&e.jsxs("div",{children:[e.jsx("dt",{children:"Note"}),e.jsx("dd",{children:ue(o,Pe("nether",t))||je.note})]})]}),e.jsx("p",{className:"plan-rule-note",children:"Target blueprint only."})]}),e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h4",{children:"Spell Gems"}),e.jsxs("span",{className:"plan-panel-meta",children:[B," slot",B===1?"":"s"," available · ",n.gems.length," listed"]})]}),he?e.jsx("div",{className:"plan-table-wrap",children:e.jsxs("table",{className:"plan-table plan-gem-table",children:[e.jsx("thead",{children:e.jsxs("tr",{children:[e.jsx("th",{scope:"col",children:"#"}),e.jsx("th",{scope:"col",children:"Spell"}),e.jsx("th",{scope:"col",children:"Class"}),e.jsx("th",{scope:"col",children:"Charges"}),e.jsx("th",{scope:"col",children:"Tier"}),e.jsx("th",{scope:"col",children:"Properties"})]})}),e.jsx("tbody",{children:n.gems.map((F,se)=>{const J=F.spellId?i.spellById.get(F.spellId)??null:null,Ie=F.propertyIds.filter(v=>!!v).map(v=>i.gemPropById.get(v)??null);return e.jsxs("tr",{children:[e.jsx("td",{className:"plan-num",children:se+1}),e.jsx("td",{children:F.spellId?J?e.jsxs(e.Fragment,{children:[e.jsx("strong",{children:J.name}),J.isNew2_0&&e.jsxs(e.Fragment,{children:[" ",e.jsx("span",{className:"mini-tag mini-gold",children:"New in 2.0"})]})]}):e.jsx("em",{children:"Unknown spell"}):e.jsx("span",{className:"plan-muted-inline",children:"Empty"})}),e.jsx("td",{children:J?e.jsx(Hn,{klass:J.klass,muted:!0}):"—"}),e.jsx("td",{className:"plan-num",children:J&&J.charges!=null?ge(J.charges):"—"}),e.jsx("td",{className:"plan-num",children:F.tier}),e.jsx("td",{children:Ie.length?Ie.map((v,A)=>e.jsxs("div",{children:[v?v.name:e.jsx("em",{children:"Unknown property"}),v!=null&&v.text?e.jsxs("span",{className:"sr-only",children:[" — ",v.text]}):null]},A)):"—"})]},se)})})]})}):e.jsx("p",{className:"plan-none",children:"No Spell Gems planned."})]}),[["Artifact note",ue(o,Pe("artifact",t))],["Spell Gems note",ue(o,Pe("gems",t))]].filter(se=>!!se[1].trim()).map(([se,J])=>e.jsxs("p",{className:"plan-slot-notes",children:[e.jsxs("strong",{children:[se,":"]})," ",J]},se)),(ue(o,Pe("slot",t))||n.notes).trim()&&e.jsxs("p",{className:"plan-slot-notes",children:[e.jsx("strong",{children:"Slot commentary:"})," ",ue(o,Pe("slot",t))||n.notes]})]})}function yi({slot:n,slotIndex:t,build:o,data:s,index:i}){var Oe;const a=n.creatureId?i.creatureById.get(n.creatureId)??null:null,r=n.fusionId?i.creatureById.get(n.fusionId)??null:null,c=Pn(n,i)||"",m=oa(n,i),k=m?i.traitById.get(m)??null:null,d=ta(n,i),h=d?i.traitById.get(d)??null:null,p=n.artifactTraitId?i.traitById.get(n.artifactTraitId)??null:null,u=aa(s,n.personality),x=sa(s),ae=n.artifact,_=ae.typeId?i.artifactTypeById.get(ae.typeId)??null:null,w=ae.spellSlotId?i.spellById.get(ae.spellSlotId)??null:null,ce=us(n),H=(a==null?void 0:a.baseStats)??null,ze=(r==null?void 0:r.baseStats)??null,ne=Ua(n,i),je=!!(H&&ze),de=n.nether,$e=de.traitIds.filter(Q=>!!Q),Ne=de.spellIds.filter(Q=>!!Q),Y=gs(n),he=n.gems.map((Q,F)=>{const se=Q.spellId?i.spellById.get(Q.spellId)??null:null,J=Q.propertyIds.filter(A=>!!A).map(A=>{var z;return((z=i.gemPropById.get(A))==null?void 0:z.name)??"Unknown property"});if(!Q.spellId&&Q.tier===1&&J.length===0)return null;const Ie=Q.spellId?(se==null?void 0:se.name)??"Unknown spell":"Empty spell",v=J.length?` · ${J.join(", ")}`:"";return{gi:F,text:`Gem ${F+1}: ${Ie} (T${Q.tier}${v})`}}).filter(Q=>!!Q),B=[];if(k&&B.push(`Innate ${k.name}`),h&&B.push(`Fused ${h.name}`),n.artifactTraitId){const Q=ae.tier<x.artifactTraitTier?` (needs T${x.artifactTraitTier})`:"";B.push(`Artifact ${(p==null?void 0:p.name)??"Unknown trait"}${Q}`)}for(const Q of $e)B.push(`Nether ${((Oe=i.traitById.get(Q))==null?void 0:Oe.name)??"Unknown trait"}`);const L=[];if(ce){const Q=(_==null?void 0:_.name)??(ae.typeId?"Unknown type":"Artifact");L.push(`${Q} T${ae.tier}/${x.maxTier}${ae.extraUpgrade?" + extra":""}`);const F=ae.statSlots.map((J,Ie)=>{var v;return J?`${((v=i.artModById.get(J))==null?void 0:v.name)??"Unknown material"} (Stat ${Fe(Ie+1)})`:null}).filter(J=>!!J),se=ae.trickSlots.map((J,Ie)=>{var v;return J?`${((v=i.artModById.get(J))==null?void 0:v.name)??"Unknown material"} (Trick ${Fe(Ie+1)})`:null}).filter(J=>!!J);if(F.length&&L.push(F.join(", ")),se.length&&L.push(se.join(", ")),n.artifactTraitId&&L.push(`Trait: ${(p==null?void 0:p.name)??"Unknown trait"}`),w){const J=ae.tier<x.artifactSpellTier?` (needs T${x.artifactSpellTier})`:"";L.push(`Spell: ${w.name}${J}`)}ae.typeId||L.push("No type chosen")}const te=[];if(Y){te.push(de.enabled?"enabled":"slot off"),$e.length&&te.push(`Traits: ${$e.map(F=>{var se;return((se=i.traitById.get(F))==null?void 0:se.name)??"Unknown"}).join(", ")}`),Ne.length&&te.push(`Spells: ${Ne.map(F=>{var se;return((se=i.spellById.get(F))==null?void 0:se.name)??"Unknown"}).join(", ")}`),de.extraGemSlots>0&&te.push(`+${de.extraGemSlots} gem slot${de.extraGemSlots===1?"":"s"}`);const Q=(o?ue(o,Pe("nether",t)):de.note)||de.note;Q.trim()&&te.push(Q.trim())}const V=((o?ue(o,Pe("slot",t)):"")||n.notes||"").trim(),C=o?[["Artifact note",ue(o,Pe("artifact",t))],["Spell Gems note",ue(o,Pe("gems",t))]].filter(Q=>!!Q[1].trim()):[];return e.jsxs("article",{className:"pb-compact-slot","data-slot":t+1,"data-creature-name":(a==null?void 0:a.name)??"","data-fusion-name":(r==null?void 0:r.name)??"","data-creature-id":n.creatureId??"",tabIndex:0,children:[e.jsxs("header",{className:"pb-compact-slot-head",children:[e.jsxs("span",{className:"pb-slot-index",children:["Slot ",t+1]}),a&&e.jsx(La,{name:a.name,sprite:a.sprite,klass:c||a.klass,size:"sm"}),e.jsxs("div",{className:"pb-compact-slot-title",children:[e.jsxs("h3",{children:[a?a.name:n.creatureId?"Unknown creature":"No creature chosen",r&&e.jsxs(e.Fragment,{children:[" ",e.jsx("span",{className:"pb-fusion-plus",children:"+"})," ",r.name]})]}),e.jsxs("div",{className:"pb-compact-tags",children:[a&&e.jsx(Hn,{klass:c||void 0}),a&&e.jsxs("span",{children:[a.race," race · ",a.family," family"]}),u&&e.jsxs("span",{className:"pb-personality",children:["Personality: ",u.name," (",qs(u),")"]}),r&&r.klass&&r.klass!==(a==null?void 0:a.klass)&&e.jsxs("span",{className:"mini-tag mini-gold",children:["class from fusion: ",r.name]}),n.fusionId&&!r&&e.jsx("span",{className:"plan-error-line",children:"Fusion partner missing from snapshot"}),n.creatureId&&!a&&e.jsx("span",{className:"plan-error-line",children:"Creature missing from snapshot"})]})]})]}),ne&&e.jsxs("div",{className:"pb-compact-stats",children:[e.jsx("span",{className:"plan-label",children:je?"Fused base stats":"Base stats"}),e.jsxs("span",{className:"pb-compact-stat-line",children:["HP ",ge(ne.health)," · Atk ",ge(ne.attack)," · Int ",ge(ne.intelligence)," · Def ",ge(ne.defense)," · Spd ",ge(ne.speed)," · Total ",e.jsx("strong",{children:ge(ne.total)}),je&&H&&H.total!==ne.total&&e.jsxs("em",{children:[" (base ",ge(H.total)," → fused ",ge(ne.total),")"]})]})]}),B.length>0&&e.jsxs("p",{className:"pb-compact-line",children:[e.jsx("span",{className:"plan-label",children:"Traits"})," ",B.join(" · ")]}),ce&&e.jsxs("p",{className:"pb-compact-line",children:[e.jsx("span",{className:"plan-label",children:"Artifact"})," ",L.join(" · ")]}),Y&&e.jsxs("p",{className:"pb-compact-line",children:[e.jsx("span",{className:"plan-label",children:"Nether Stone"})," ",te.join(" · ")]}),he.length>0&&e.jsxs("div",{className:"pb-compact-line pb-compact-gems",children:[e.jsx("span",{className:"plan-label",children:"Spell Gems"})," ",he.map(Q=>e.jsx("span",{className:"pb-compact-gem",children:Q.text},Q.gi))]}),C.map(([Q,F])=>e.jsxs("p",{className:"pb-compact-line pb-compact-notes",children:[e.jsx("span",{className:"plan-label",children:Q})," ",F.trim()]},Q)),V&&e.jsxs("p",{className:"pb-compact-line pb-compact-notes",children:[e.jsx("span",{className:"plan-label",children:"Slot commentary"})," ",V]})]})}function ki({build:n,data:t,index:o}){const s=n.specializationId?o.specById.get(n.specializationId)??null:null,i=Aa(n,t);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Specialization"}),s&&e.jsxs("span",{className:"plan-inline-badge",children:[s.abbreviation," · ",s.name]})]}),s?e.jsxs(e.Fragment,{children:[e.jsxs("div",{className:"plan-tag-row",children:[s.isChallenge&&e.jsx("span",{className:"mini-tag mini-red",children:"Challenge"}),s.isNew2_0&&e.jsx("span",{className:"mini-tag mini-gold",children:"New in 2.0"}),s.starterAllowed&&e.jsx("span",{className:"mini-tag mini-green",children:"Starter-eligible"}),!s.isChallenge&&!s.isNew2_0&&!s.starterAllowed&&e.jsx("span",{className:"mini-tag",children:"Advanced"}),e.jsxs("span",{className:"plan-muted-inline",children:[i.length," perks in tree"]})]}),e.jsx("p",{className:"plan-prose",children:s.description}),s.unlockText&&e.jsxs("p",{className:"plan-rule-note",children:[e.jsx("strong",{children:"Unlock:"})," ",s.unlockText]})]}):n.specializationId?e.jsxs("p",{className:"plan-error-line",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," The chosen specialization is not in this data snapshot."]}):e.jsx("p",{className:"plan-none",children:"No specialization chosen yet."})]})}function vi({build:n,data:t,index:o}){const s=n.specializationId?o.specById.get(n.specializationId)??null:null,{spent:i}=Sn(n,t),a=bn(n,t);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsxs("h3",{children:["Perks",s?` — ${s.name}`:""]}),e.jsxs("span",{className:"plan-count-pill",children:[ge(i)," points spent"]})]}),e.jsxs("p",{className:"plan-rule-note",children:[t.rules.teamRules.perkPointRule," Perks are listed in the author's pick order."]}),a.length===0?e.jsx("p",{className:"plan-none",children:s?`No ${s.name} perks selected.`:"Choose a specialization to activate its perk tree."}):e.jsx("div",{className:"plan-table-wrap",children:e.jsxs("table",{className:"plan-table plan-perk-table",children:[e.jsx("thead",{children:e.jsxs("tr",{children:[e.jsx("th",{scope:"col",children:"Order"}),e.jsx("th",{scope:"col",children:"Perk"}),e.jsx("th",{scope:"col",children:"Ranks"}),e.jsx("th",{scope:"col",children:"Cost"}),e.jsx("th",{scope:"col",children:"Effect"})]})}),e.jsx("tbody",{children:a.map(({perk:r,rank:c,orderIndex:m})=>e.jsxs("tr",{children:[e.jsxs("td",{className:"plan-num plan-perk-order",children:["#",m+1]}),e.jsxs("td",{children:[e.jsx("strong",{children:r.name}),e.jsxs("div",{className:"plan-trait-tags",children:[r.ascension&&e.jsx("span",{className:"mini-tag mini-violet",children:"Ascension"}),r.anointmentEligible?e.jsx("span",{className:"mini-tag mini-green",children:"Anointment eligible"}):e.jsx("span",{className:"mini-tag",children:"Not anointment"})]})]}),e.jsxs("td",{className:"plan-num",children:[c," / ",r.ranks]}),e.jsxs("td",{className:"plan-num",children:[ge(r.costPerRank)," × ",c," = ",e.jsx("strong",{children:ge(c*r.costPerRank)})]}),e.jsx("td",{children:r.text})]},r.id))})]})})]})}function wi(n,t){const o=new Set;return n.anointments.map((s,i)=>{const a=t.perkById.get(s)??null;let r=null;return a?a.anointmentEligible?o.has(s)&&(r="Duplicate selection"):r=a.anointmentExcludedBy2_0?"Ineligible — excluded in 2.0":"Ineligible as an Anointment":r="Unknown perk — not in snapshot",a&&o.add(s),{pid:s,i,perk:a,issue:r}})}function ji({build:n,data:t,index:o}){const s=n.specializationId?o.specById.get(n.specializationId)??null:null,i=t.rules.anointmentRules,a=Wn(n,t),r=Vn(n,t,"Highborn"),c=Vn(n,t,"Master of All"),m=[`base ${i.baseCap}`];r&&m.push(`Highborn +${n.ascensionAllSpecs?i.royal.highbornAscensionExtra:i.royal.highbornExtra}`),c&&m.push(`Master of All +${i.royal.masterOfAllExtra}`);const k=n.anointments.length>a,d=wi(n,o);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Anointments"}),e.jsxs("span",{className:`plan-count-pill${k?" is-bad":""}`,children:[n.anointments.length," / ",a," cap"]})]}),e.jsxs("p",{className:"plan-rule-note",children:["Effective cap: ",m.join(" + ")," = ",e.jsx("strong",{children:a}),".",(s==null?void 0:s.name)==="Royal"&&n.ascensionAllSpecs?" Highborn ascension mode is on: all other non-challenge specializations are treated as ascended.":""]}),k&&e.jsxs("p",{className:"plan-error-line",role:"alert",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," ",n.anointments.length," Anointments are equipped, but the cap for this setup is ",a,"."]}),d.length===0?e.jsx("p",{className:"plan-none",children:"No Anointments equipped."}):e.jsx("ul",{className:"plan-anoint-list",children:d.map(({pid:h,i:p,perk:u,issue:x})=>e.jsxs("li",{className:`plan-anoint${x?" is-bad":""}`,children:[e.jsxs("div",{className:"plan-anoint-head",children:[e.jsx("strong",{children:u?u.name:"Unknown perk"}),u&&e.jsx("span",{className:"plan-home-spec",children:u.specName}),x&&e.jsx("span",{className:"mini-tag mini-red",children:x})]}),u&&e.jsx("p",{className:"plan-anoint-text",children:u.text})]},`${h}-${p}`))}),e.jsxs("p",{className:"plan-rule-note",children:[e.jsx("strong",{children:"Where they come from:"})," ",i.sources," ",i.sourceKind]})]})}function Ni({build:n,data:t,index:o}){const s=t.rules.relicRules,i=n.relics.reduce((a,r)=>a+(r.relicId?Xn(r.rank,t).total:0),0);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Relics"}),e.jsxs("span",{className:"plan-count-pill",children:[n.relics.length," planned · ",ge(i)," Piety"]})]}),e.jsxs("p",{className:"plan-rule-note",children:["Unlock ",ge(s.unlockCostPiety)," Piety; upgrades: ",s.upgradeCostFormula,". ",s.attunement]}),n.relics.length===0?e.jsx("p",{className:"plan-none",children:"No Relics planned."}):e.jsx("div",{className:"plan-relic-list",children:n.relics.map(a=>{var p;const r=a.relicId?o.relicById.get(a.relicId)??null:null;if(!r)return e.jsx("div",{className:"plan-relic",children:e.jsxs("p",{className:"plan-error-line",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," ",a.relicId?"Unknown Relic entry":"Relic not chosen"," (rank ",a.rank,")."]})},a.id);const c=Xn(a.rank,t);let m;if(a.bearer==null)m="Unattuned";else if(a.bearer<0||a.bearer>5)m=`Invalid bearer (${a.bearer})`;else{const u=n.party[a.bearer],x=u!=null&&u.creatureId?o.creatureById.get(u.creatureId)??null:null;m=`Slot ${a.bearer+1} — ${x?x.name:"Empty"}`}const k=[...r.ranks].sort((u,x)=>u.rank-x.rank),d=k.filter(u=>u.rank<=a.rank),h=d.length?d[d.length-1].rank:null;return e.jsxs("div",{className:"plan-relic",children:[e.jsxs("div",{className:"plan-relic-head",children:[e.jsx("strong",{className:"plan-relic-name",children:r.name}),e.jsx("span",{className:"plan-relic-title",children:r.title}),e.jsxs("span",{className:"mini-tag mini-gold",children:["Rank ",a.rank]})]}),e.jsxs("div",{className:"plan-relic-meta",children:[e.jsxs("span",{children:[e.jsx("em",{children:"God"})," ",r.god]}),e.jsxs("span",{children:[e.jsx("em",{children:"Stat bonus"})," ",r.statBonus," (+",s.statBonusPerRankPct,"% per rank)"]}),e.jsxs("span",{children:[e.jsx("em",{children:"Bearer"})," ",m]}),e.jsxs("span",{children:[e.jsx("em",{children:"Piety"})," Awaken ",ge(c.unlock)," + upgrades ",ge(c.upgrades)," = ",e.jsx("strong",{children:ge(c.total)})]})]}),ue(n,zn(r.id)).trim()&&e.jsxs("p",{className:"plan-slot-notes",children:[e.jsx("strong",{children:"Relic note:"})," ",ue(n,zn(r.id))]}),d.length===0?e.jsxs("p",{className:"plan-muted-line",children:["No rank effects unlocked yet — the first unlocks at rank ",((p=k[0])==null?void 0:p.rank)??10,"."]}):e.jsx("ul",{className:"plan-effect-list",children:d.map(u=>e.jsxs("li",{className:u.rank===h?"is-newest":void 0,children:[e.jsxs("span",{className:"plan-rank-badge",children:["Rank ",u.rank]}),e.jsx("span",{children:u.text}),u.rank===h&&e.jsx("span",{className:"mini-tag mini-gold",children:"Newest"})]},u.rank))})]},a.id)})})]})}function $i({build:n,index:t}){const o=Object.entries(n.cardTargets).filter(([,s])=>s>0);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Card targets"}),e.jsxs("span",{className:"plan-count-pill",children:[o.length," set",o.length===1?"":"s"," targeted"]})]}),e.jsx("p",{className:"plan-rule-note",children:"Card drops come from that family's creatures; higher Knowledge improves odds; set bonuses are account-wide."}),o.length===0?e.jsx("p",{className:"plan-none",children:"No card set targets."}):e.jsx("div",{className:"plan-cardset-list",children:o.map(([s,i])=>{const a=t.cardById.get(s);if(!a)return e.jsx("div",{className:"plan-cardset",children:e.jsxs("p",{className:"plan-error-line",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," Unknown card set entry (",s,") — target Tier ",Fe(i),"."]})},s);const r=[...a.tiers].sort((m,k)=>m.tier-k.tier),c=Math.round(i);return e.jsxs("div",{className:"plan-cardset",children:[e.jsxs("div",{className:"plan-cardset-head",children:[e.jsxs("strong",{children:[a.family," cards"]}),e.jsxs("span",{className:"mini-tag mini-gold",children:["Target Tier ",Fe(c)]}),c>r.length&&e.jsxs("span",{className:"mini-tag mini-red",children:["Beyond ",r.length," tiers"]})]}),ue(n,Jn(s)).trim()&&e.jsxs("p",{className:"plan-slot-notes",children:[e.jsx("strong",{children:"Card note:"})," ",ue(n,Jn(s))]}),e.jsx("ul",{className:"plan-tier-list",children:r.map(m=>{const k=c>=m.tier,d=c===m.tier;return e.jsxs("li",{className:`${k?"is-reached":""}${d?" is-target":""}`.trim()||void 0,children:[e.jsxs("span",{className:"plan-tier-name",children:["Tier ",Fe(m.tier)," ",e.jsx("em",{children:m.required>0?`${m.required} cards`:"card count unlisted"})]}),e.jsx("span",{className:"plan-tier-text",children:m.text}),e.jsx("span",{className:`mini-tag${d?" mini-gold":k?" mini-green":""}`,children:d?"Target":k?"Reached":"Not reached"})]},m.tier)})})]},s)})})]})}function Si({build:n,data:t}){const o=Object.entries(n.guildTargets).filter(([,s])=>s>0);return e.jsxs("div",{className:"plan-panel",children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Guild targets"}),e.jsxs("span",{className:"plan-count-pill",children:[o.length," target",o.length===1?"":"s"]})]}),e.jsx("p",{className:"plan-rule-note",children:t.reference.guildNotes}),o.length===0?e.jsx("p",{className:"plan-none",children:"No Guild targets set."}):e.jsx("div",{className:"plan-guild-list",children:o.map(([s,i])=>{const a=t.reference.guilds.find(r=>r.id===s);return a?e.jsxs("div",{className:"plan-guild",children:[e.jsxs("div",{className:"plan-guild-head",children:[e.jsx("strong",{children:a.name}),e.jsxs("span",{className:"mini-tag mini-gold",children:["Target rank ",i," / 50"]})]}),e.jsxs("p",{className:"plan-guild-meta",children:[e.jsx("em",{children:"Currency"})," ",a.currency," · ",e.jsx("em",{children:"Receptionist"})," ",a.receptionist]}),e.jsxs("p",{className:"plan-guild-bonuses",children:[e.jsx("em",{children:"Bonuses"})," ",a.bonuses.join(" · ")]}),e.jsxs("p",{className:"plan-guild-unlock",children:[e.jsx("em",{children:"Unlock"})," ",a.unlock]}),ue(n,Yn(s)).trim()&&e.jsxs("p",{className:"plan-slot-notes",children:[e.jsx("strong",{children:"Guild note:"})," ",ue(n,Yn(s))]})]},s):e.jsxs("p",{className:"plan-error-line",children:[e.jsx(rn,{size:14,"aria-hidden":"true"})," Unknown Guild entry (",s,") — target rank ",i,"."]},s)})}),e.jsxs("p",{className:"plan-rule-note",children:["Guild reference: ",e.jsx("a",{href:Fa,target:"_blank",rel:"noreferrer noopener",children:Ga})]})]})}function zi({build:n,data:t,index:o}){const s=n.macros??[],i={data:t,index:o};return e.jsxs("div",{className:"plan-panel","data-plan-macros":!0,children:[e.jsxs("div",{className:"plan-panel-head",children:[e.jsx("h3",{children:"Macros"}),e.jsxs("span",{className:"plan-count-pill",children:[s.length," macro",s.length===1?"":"s"]})]}),e.jsx("p",{className:"plan-rule-note",children:"Planning reference — recreate these lines in the in-game Macro Editor. Atlas does not run macros."}),s.length===0?e.jsx("p",{className:"plan-none",children:"No macros planned for this build."}):e.jsx("div",{className:"plan-macro-list",children:s.map(a=>e.jsxs("div",{className:"plan-macro",children:[e.jsxs("div",{className:"plan-macro-head",children:[e.jsx("strong",{children:a.name.trim()||Zn.title.text}),e.jsxs("span",{className:"mini-tag",children:[a.lines.length," / ",Ra," lines"]})]}),a.lines.length===0?e.jsx("p",{className:"plan-none",children:Zn.emptyMacro.text}):e.jsx("ol",{className:"plan-macro-lines",children:a.lines.map((r,c)=>{const m=Xt(r,i);return e.jsxs("li",{className:m.complete?void 0:"is-incomplete",children:[m.text,m.complete?null:e.jsxs("span",{className:"plan-macro-missing",children:[" (needs ",m.missing.join(", "),")"]})]},c)})})]},a.id))})]})}function Ii({build:n,data:t,index:o}){const s=n.specializationId?o.specById.get(n.specializationId)??null:null,i=bn(n,t),a=Wn(n,t),r=n.anointments.map(p=>o.perkById.get(p)??null).filter(p=>!!p),c=n.relics.filter(p=>!!p.relicId).map(p=>{const u=o.relicById.get(p.relicId)??null;return u?{name:u.name,rank:p.rank,bearer:p.bearer}:null}).filter(p=>!!p),m=Object.entries(n.cardTargets).filter(([,p])=>p>0).map(([p,u])=>{const x=o.cardById.get(p);return x?`${x.family} Tier ${Fe(u)}`:`${p} Tier ${Fe(u)}`}),k=Object.entries(n.guildTargets).filter(([,p])=>p>0).map(([p,u])=>{const x=t.reference.guilds.find(ae=>ae.id===p);return`${(x==null?void 0:x.name)??p} rank ${u}`}),d=[];d.push({key:"spec",label:"Specialization",text:s?`${s.name}${s.isChallenge?" (Challenge)":""}`:n.specializationId?"Unknown specialization":"Any specialization"}),i.length&&d.push({key:"perks",label:`Perks (${i.length})`,text:i.map(({perk:p,rank:u,orderIndex:x})=>`#${x+1} ${p.name} ${u}/${p.ranks}`).join(" · ")}),r.length&&d.push({key:"anointments",label:`Anointments (${n.anointments.length}/${a})`,text:r.map(p=>`${p.name} (${p.specName})`).join(" · ")}),c.length&&d.push({key:"relics",label:"Relics",text:c.map(p=>`${p.name} rank ${p.rank}${p.bearer!=null?` · Slot ${p.bearer+1}`:""}`).join(" · ")}),m.length&&d.push({key:"cards",label:"Card targets",text:m.join(" · ")}),k.length&&d.push({key:"guilds",label:"Guild targets",text:k.join(" · ")});const h=(n.macros??[]).map(p=>`${p.name.trim()||"Macro"} (${p.lines.length} / ${Ra} lines)`);return h.length&&d.push({key:"macros",label:"Macros",text:h.join(" · ")}),e.jsx("div",{className:"pb-team-compact",children:d.map(p=>e.jsxs("p",{children:[e.jsx("strong",{children:p.label})," ",e.jsx("span",{children:p.text})]},p.key))})}function bs(n){return JSON.stringify([n.kind,n.label,n.detail??"",n.evidence??"",n.confidence,n.evidenceUrl??"",n.location??"",n.cost??"",n.prerequisites??""])}function Ci(n){const t=new Map;let o=1;for(const s of n)for(const i of s.claims){const a=bs(i);t.has(a)||(t.set(a,o),o+=1)}return t}function Ti({item:n,citationNumbers:t}){return e.jsxs("div",{className:"plan-source-item is-compact","data-source-key":n.key,tabIndex:0,children:[e.jsx("h4",{className:"plan-source-item-title",children:n.title}),n.claims.length===0?e.jsx("p",{className:"plan-muted-line pb-source-unknown",children:"Unknown — no source recorded for this item in the 2.0 snapshot."}):e.jsx("ul",{className:"plan-compact-claims",children:n.claims.map((o,s)=>{const i=(t==null?void 0:t.get(bs(o)))??s+1,a=ia(o.evidence&&o.evidence!=="none"?o.evidence:o.confidence);return e.jsxs("li",{className:`is-${o.confidence}`,children:[e.jsxs("span",{className:"pb-cite-num",children:["[",i,"]"]})," ",e.jsx("strong",{children:Me(o.label)}),o.cost?` · ${Me(o.cost)}`:"",o.prerequisites?` · Needs: ${Me(o.prerequisites)}`:"",e.jsxs("span",{className:"plan-compact-ev",children:[" [",a,"]"]})]},s)})})]})}function Pi({claim:n,data:t}){const o=Ks(fi(t)),s=n.evidence?o.find(u=>u.id===n.evidence):void 0,i=n.evidence&&n.evidence!=="none"?n.evidence:n.confidence,a=ia(i),r=za(n.evidenceUrl)??(s==null?void 0:s.url)??"",c=Me(Ea[n.kind]??na(n.kind||"unknown")),m=Me(n.label),k=Me(n.detail),d=Me(n.location),h=Me(n.cost),p=Me(n.prerequisites);return e.jsxs("article",{className:`claim claim-${n.confidence} pb-full-claim`,children:[e.jsxs("div",{className:"claim-head",children:[e.jsxs("span",{className:"claim-kind",children:[n.kind==="realm"||n.kind==="exotic"?e.jsx(It,{size:13}):n.kind==="unknown"?e.jsx(Ws,{size:13}):e.jsx(yo,{size:13}),c]}),e.jsx("span",{className:`conf-badge conf-${n.confidence}`,children:a})]}),e.jsx("div",{className:"claim-label",children:m}),k&&e.jsx("p",{className:"claim-detail",children:k}),(d||h||p)&&e.jsxs("dl",{className:"claim-meta",children:[d&&e.jsxs("div",{children:[e.jsxs("dt",{children:[e.jsx(It,{size:11}),"Where"]}),e.jsx("dd",{children:d})]}),h&&e.jsxs("div",{children:[e.jsxs("dt",{children:[e.jsx(fo,{size:11}),"Cost"]}),e.jsx("dd",{children:h})]}),p&&e.jsxs("div",{children:[e.jsxs("dt",{children:[e.jsx(xo,{size:11}),"Requires"]}),e.jsx("dd",{children:p})]})]}),e.jsxs("div",{className:"claim-foot pb-claim-foot",children:[r?e.jsxs("a",{href:r,target:"_blank",rel:"noreferrer noopener",className:"evidence-link",children:[(s==null?void 0:s.label)??a," ",e.jsx(Zt,{size:11,"aria-hidden":"true"})]}):e.jsx("span",{className:"evidence-name",children:(s==null?void 0:s.label)??(n.evidence&&n.evidence!=="none"?a:"No source recorded")}),r&&e.jsx("span",{className:"pb-claim-url",children:r})]})]})}function Dt({notes:n,onSave:t,readOnlyHint:o}){const[s,i]=M.useState(n),[a,r]=M.useState(!1),[c,m]=M.useState(null);M.useEffect(()=>{a||i(n)},[n,a]);const k=()=>{const h=s.trim();h!==n.trim()&&t(h),r(!1),m(Date.now())},d=()=>{i(n),r(!1)};return e.jsxs("div",{className:"pb-notes-editor pb-screen-only","data-notes-editor":!0,children:[e.jsxs("div",{className:"pb-notes-editor-head",children:[e.jsx("span",{className:"plan-label",children:"Build notes"}),c&&!a&&e.jsxs("span",{className:"pb-notes-saved",children:[e.jsx(Oa,{size:12,"aria-hidden":"true"})," Saved to build"]}),o&&!a&&e.jsx("span",{className:"pb-notes-hint",children:o})]}),a?e.jsxs(e.Fragment,{children:[e.jsx("textarea",{className:"input pb-notes-textarea",value:s,onChange:h=>i(h.target.value),rows:4,"aria-label":"Edit build notes",placeholder:"Pilot notes, turn order, swap instructions…"}),e.jsxs("div",{className:"pb-notes-actions",children:[e.jsx("button",{type:"button",className:"btn btn-sm btn-primary",onClick:k,children:"Save notes"}),e.jsx("button",{type:"button",className:"btn btn-sm btn-ghost",onClick:d,children:"Cancel"})]})]}):e.jsx("div",{className:"pb-notes-actions",children:e.jsx("button",{type:"button",className:"btn btn-sm",onClick:()=>r(!0),children:n.trim()?"Edit build notes":"Add build notes"})})]})}const Bi={"data-backed":"Data-backed stats",mixed:"Mixed stats",proxy:"Proxy stats","profile-only":"Profile only"};function Ai({badges:n}){return n.length===0?null:e.jsx("div",{className:"pb-v42-chips","aria-label":"Scenario badges",children:n.map(t=>e.jsx("span",{className:"pb-v42-chip",children:t},t))})}function Mi({meta:n}){const t=n.level;return e.jsxs("div",{className:"pb-v42-inst","data-instability":t,children:[e.jsxs("div",{className:"pb-v42-inst-head",children:[e.jsx("span",{className:"pb-v42-cap",children:"Realm Instability"}),e.jsx("strong",{children:t===0?"0 · Off":`${t} / 5`}),e.jsx("span",{className:`pb-v42-status${t>0?" is-partial":""}`,children:t===0?"No modifiers applied":n.statusLabel})]}),e.jsx("div",{className:"pb-v42-inst-scale",role:"img","aria-label":`Realm Instability level ${t} of 5. ${t===0?"Off.":n.summary}`,children:[0,1,2,3,4,5].map(o=>e.jsx("span",{className:`pb-v42-inst-dot${o===t?" is-on":""}${o<t?" is-below":""}`},o))}),e.jsx("p",{className:"pb-v42-note",children:n.summary})]})}function Ri({perTurn:n,wavesTotal:t=0,waveNums:o=[]}){if(n.length===0)return null;const s=640,i=168,a=44,r=16,c=14,m=32,k=s-a-r,d=i-c-m,h=w=>a+(n.length<=1?k/2:w/(n.length-1)*k),p=w=>c+d-Math.max(0,Math.min(100,w))/100*d,u=n.map((w,ce)=>`${h(ce).toFixed(1)},${p(w.enemyHpRemainingPct).toFixed(1)}`).join(" "),x=n.map((w,ce)=>`${h(ce).toFixed(1)},${p(w.teamHpRemainingPct).toFixed(1)}`).join(" "),ae=n[n.length-1],_=Math.max(1,Math.ceil(n.length/8));return e.jsxs("div",{className:"pb-v42-chart",children:[e.jsxs("div",{className:"pb-v42-chart-legend",children:[e.jsxs("span",{className:"is-enemy",children:[e.jsx("i",{"aria-hidden":"true"})," Enemy HP left"]}),e.jsxs("span",{className:"is-team",children:[e.jsx("i",{"aria-hidden":"true"})," Team HP left"]}),t>1&&e.jsxs("span",{className:"is-wave",children:["Waves on x-axis: ",t]})]}),e.jsxs("svg",{viewBox:`0 0 ${s} ${i}`,className:"pb-v42-svg",role:"img","aria-label":`HP remaining across ${n.length} turn${n.length===1?"":"s"}: enemy HP ends at ${ae.enemyHpRemainingPct}%, team HP ends at ${ae.teamHpRemainingPct}%.`,children:[[0,50,100].map(w=>e.jsxs("g",{children:[e.jsx("line",{x1:a,x2:s-r,y1:p(w),y2:p(w),className:"pb-v42-grid"}),e.jsx("text",{x:a-6,y:p(w)+4,textAnchor:"end",className:"pb-v42-axis",children:w})]},w)),u&&e.jsx("polyline",{points:u,className:"pb-v42-line is-enemy"}),x&&e.jsx("polyline",{points:x,className:"pb-v42-line is-team"}),n.map((w,ce)=>e.jsxs("g",{children:[e.jsx("circle",{cx:h(ce),cy:p(w.enemyHpRemainingPct),r:"3.2",className:"pb-v42-dot is-enemy"}),e.jsx("circle",{cx:h(ce),cy:p(w.teamHpRemainingPct),r:"3.2",className:"pb-v42-dot is-team"}),(ce%_===0||ce===n.length-1)&&e.jsx("text",{x:h(ce),y:i-10,textAnchor:"middle",className:"pb-v42-axis",children:t>1&&o[ce]!=null?`W${o[ce]}·T${w.turn}`:`T${w.turn}`})]},w.turn))]})]})}function Ei({ladder:n}){const t=typeof n.targetRd=="number"?`RD ${n.targetRd}`:"default RD";return e.jsxs("div",{className:"pb-v42-ladder","data-anchor-depth":n.anchorDepth,children:[e.jsxs("div",{className:"pb-v42-ladder-head",children:[e.jsx("span",{className:"pb-v42-cap",children:"Benchmark ladder"}),e.jsxs("span",{className:"pb-v42-note",children:["Real scenario library checks at target depth · ",t," · Ally Lv ",n.targetLevel]})]}),e.jsx("div",{className:"pb-v42-ladder-track",children:n.checks.map((o,s)=>{const i=o.def,a=o.readiness?Bi[o.readiness]??o.readiness:null;return e.jsxs("div",{className:`pb-v42-ladder-step${o.available?"":" is-missing"}`,children:[e.jsxs("div",{className:"pb-v42-ladder-step-head",children:[e.jsx("span",{className:"pb-v42-ladder-num","aria-hidden":"true",children:s+1}),e.jsx("strong",{children:o.label}),(i==null?void 0:i.realmDepth)!=null&&e.jsxs("span",{className:"pb-v42-ladder-rd",children:["RD ",i.realmDepth]})]}),e.jsx("span",{className:"pb-v42-ladder-name",children:i?i.name:"Unavailable in this snapshot"}),e.jsxs("div",{className:"pb-v42-ladder-tags",children:[a&&e.jsx("span",{className:"pb-v42-chip",children:a}),o.isProxy&&e.jsx("span",{className:"pb-v42-chip is-proxy",children:"Labeled proxy"}),o.scenarioId&&!o.isProxy&&e.jsx("span",{className:"pb-v42-chip is-data",children:"Snapshot scenario"})]}),(i==null?void 0:i.description)&&e.jsx("span",{className:"pb-v42-ladder-desc",children:i.description})]},o.id)})}),n.notes.length>0&&e.jsx("ul",{className:"pb-v42-notes",children:n.notes.slice(0,4).map((o,s)=>e.jsx("li",{children:o},s))})]})}function Ui({presets:n,defaultId:t}){var o;return e.jsxs("div",{className:"pb-v42-presets","data-preset-count":n.length,children:[e.jsxs("div",{className:"pb-v42-presets-head",children:[e.jsx("span",{className:"pb-v42-cap",children:"Optimizer goal presets"}),e.jsxs("span",{className:"pb-v42-note",children:["Default: ",((o=n.find(s=>s.id===t))==null?void 0:o.label)??t]})]}),e.jsx("div",{className:"pb-v42-preset-grid",children:n.map(s=>e.jsxs("div",{className:`pb-v42-preset${s.id===t?" is-default":""}`,"data-preset-id":s.id,children:[e.jsxs("div",{className:"pb-v42-preset-head",children:[e.jsx("strong",{children:s.label}),s.id===t&&e.jsx("span",{className:"pb-v42-chip is-default",children:"Default"}),s.objectiveLabel&&e.jsx("span",{className:"pb-v42-chip is-objective",children:s.objectiveLabel})]}),e.jsxs("p",{className:"pb-v42-preset-opt",children:[e.jsx("span",{"aria-hidden":"true",children:"▸"})," ",s.optimizes]}),s.sacrifices&&e.jsxs("p",{className:"pb-v42-preset-sac",children:[e.jsx("span",{"aria-hidden":"true",children:"▾"})," ",s.sacrifices]}),e.jsxs("div",{className:"pb-v42-preset-foot",children:[e.jsx("span",{children:s.weightSummary}),(s.softCost||s.hardRd)&&e.jsxs("span",{className:"pb-v42-preset-flags",children:[s.softCost?"Soft cost":"",s.softCost&&s.hardRd?" · ":"",s.hardRd?"Hard RD filter":""]})]})]},s.id))})]})}function Li({objectives:n,scenarioCount:t,categoryCounts:o}){return e.jsxs("div",{className:"pb-v42-ref",children:[e.jsxs("div",{className:"pb-v42-ref-col",children:[e.jsx("span",{className:"pb-v42-cap",children:"Objectives"}),e.jsx("ul",{className:"pb-v42-ref-list",children:n.map(s=>e.jsxs("li",{children:[e.jsx("strong",{children:s.label}),e.jsx("span",{children:s.description})]},s.mode))}),e.jsx("span",{className:"pb-v42-cap pb-v42-cap-gap",children:"Custom scenario & depth"}),e.jsxs("ul",{className:"pb-v42-ref-list",children:[e.jsxs("li",{children:[e.jsx("strong",{children:"Scenario library"}),e.jsxs("span",{children:[t>0?`${t.toLocaleString("en-US")} in-game scenarios`:"In-game scenarios"," · ",o.map(s=>`${s.label} ${s.count}`).join(" · ")||"Realm, Story, Nether boss, Gate, Master, False God","."]})]}),e.jsxs("li",{children:[e.jsx("strong",{children:"Custom encounter"}),e.jsx("span",{children:"Build waves and enemy creatures in Numbers; custom encounters are labelled Custom in the simulator summary."})]}),e.jsxs("li",{children:[e.jsx("strong",{children:"Realm Depth"}),e.jsx("span",{children:"Teleportation Shrine depth is availability/label metadata (RD 1–99999); no enemy level curve is invented."})]})]})]}),e.jsxs("div",{className:"pb-v42-ref-col",children:[e.jsx("span",{className:"pb-v42-cap",children:"Stage presets (advisory caps)"}),e.jsx("div",{className:"pb-v42-stage-list",children:Js.map(s=>{const i=Ys[s];return e.jsxs("div",{className:"pb-v42-stage",children:[e.jsxs("strong",{children:[i.label," ",e.jsx("em",{children:i.band})]}),e.jsx("span",{children:i.summary})]},s)})}),e.jsx("p",{className:"pb-v42-note",children:"Stage envelopes are planning caps for Optimize, not game restrictions; use legality checks in Checks."})]})]})}function Oi({gearMode:n,baselines:t,horizon:o,level:s,difficultyLabel:i}){const a=n!=="max";return e.jsxs("div",{className:"pb-v42-assume",children:[e.jsx("span",{className:"pb-v42-chip is-gear",children:a?"Benchmark gear":"Max gear"}),e.jsxs("span",{className:"pb-v42-assume-meta",children:["Lv ",s," · ",o," turns · ",t.join(", ")," · ",i]})]})}const Di=`/* ==========================================================================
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

/* Per-build macros panel (Workstream J) */
.playbook-page .plan-macro-list { display: flex; flex-direction: column; gap: 8px; margin-top: 6px; }
.playbook-page .plan-macro { padding: 6px 8px; border: 1px solid var(--obs-line, #2b3026); background: #101410; }
.playbook-page .plan-macro-head { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
.playbook-page .plan-macro-head strong { font-size: 12px; color: var(--ink, #e6e4d8); }
.playbook-page .plan-macro-lines { margin: 4px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
.playbook-page .plan-macro-lines li { font-size: 11.5px; line-height: 1.4; color: var(--ink-soft, #c9c7b8); overflow-wrap: anywhere; }
.playbook-page .plan-macro-lines li.is-incomplete { color: var(--warning, #d9a95c); }
.playbook-page .plan-macro-missing { font-size: 11px; }\r
`,Fi=`/* ==========================================================================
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
`,Pa="atlas.playbook.snapshot.v1.";function Ft(n){return JSON.parse(JSON.stringify(n))}function Gi(n){try{const t=window.sessionStorage.getItem(`${Pa}${n}`);if(!t)return null;const o=JSON.parse(t);return!o||typeof o!="object"||!o.meta||!o.build||!o.config||o.meta.buildId!==n?null:o}catch{return null}}function _i(n,t){try{t?window.sessionStorage.setItem(`${Pa}${n}`,JSON.stringify(t)):window.sessionStorage.removeItem(`${Pa}${n}`)}catch{}}function Na(n){const[t,o]=M.useState(()=>typeof window<"u"&&typeof window.matchMedia=="function"?window.matchMedia(n).matches:!1);return M.useEffect(()=>{if(typeof window>"u"||typeof window.matchMedia!="function")return;const s=window.matchMedia(n),i=()=>o(s.matches);if(i(),typeof s.addEventListener=="function")return s.addEventListener("change",i),()=>s.removeEventListener("change",i)},[n]),t}function Gt(){return new Promise(n=>{if(typeof window>"u"||typeof window.requestAnimationFrame!="function"){n();return}window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>n()))})}function Hi(n,t,o){if(n.length===0)return[];if(o<=1)return n.map(()=>o===1?1:null);const s=Array.from({length:o},()=>0);for(const k of t){if(k.side!=="enemy")continue;const d=k;let h=typeof d.wave=="number"&&Number.isFinite(d.wave)?d.wave:null;if(h==null&&d.uid){const u=/^enemy:w(\d+):/.exec(d.uid);u&&(h=Number(u[1]))}const p=h??0;p>=0&&p<s.length&&(s[p]+=Math.max(0,k.maxHp))}const i=s.reduce((k,d)=>k+d,0);if(i<=0||s.some(k=>k<=0))return n.map(()=>null);const a=[];let r=0;for(const k of s)r+=k,a.push(r);const c=i*.0015;let m=0;return n.map((k,d)=>{const p=(1-Math.max(0,Math.min(100,k.enemyHpRemainingPct))/100)*i;let u=1;for(;u<o&&p>a[u-1]+c;)u+=1;return u<o&&p<=a[u-1]+c&&m>=a[u-1]-c&&d>0&&(u+=1),m=p,u})}async function qi(n){try{if(navigator.clipboard&&typeof navigator.clipboard.writeText=="function")return await navigator.clipboard.writeText(n),!0}catch{}try{const t=document.createElement("textarea");t.value=n,t.style.position="fixed",t.style.top="-1000px",t.style.opacity="0",document.body.appendChild(t),t.select();const o=document.execCommand("copy");return t.remove(),o}catch{return!1}}function Ki(n){const t=new Map;for(const o of n){const s=o.message.match(/^Slot (\d+):\s*(.*)$/),i=`${o.severity}|${s?s[2]:o.message}`,a=t.get(i)??{severity:o.severity,base:s?s[2]:o.message,slots:[],message:o.message};s&&!a.slots.includes(Number(s[1]))&&a.slots.push(Number(s[1])),t.set(i,a)}return[...t.values()].map(o=>{if(o.slots.length<=1)return{key:`${o.severity}|${o.message}`,severity:o.severity,text:o.message};const s=[...o.slots].sort((r,c)=>r-c),i=s[s.length-1]-s[0]===s.length-1,a=s.length>2&&i?`Slots ${s[0]}–${s[s.length-1]}`:`Slots ${s.join(", ")}`;return{key:`${o.severity}|${o.base}`,severity:o.severity,text:`${a}: ${o.base}`}})}function _e(n,t=110){const o=(n??"").replace(/\s+/g," ").trim().length;return o===0?0:Math.max(1,Math.ceil(o/Math.max(20,t)))}function $a(n){var Oe,Q,F,se,J,Ie;const{build:t,config:o,data:s,index:i,guide:a,keyIndex:r,sources:c,issues:m,groupedIssues:k,simResult:d,simOptions:h,simResolved:p,simSummary:u,shared:x,progress:ae,progressSummary:_,snapshotMeta:w,generatedAt:ce}=n,H=[],ze=new Map,ne=new Set(o.sections),je=a.origin,de=t.party.map((v,A)=>({slot:v,i:A})).filter(({slot:v})=>!gn(v)),$e=t.party.map((v,A)=>({slot:v,i:A})).filter(({slot:v})=>gn(v)).map(({i:v})=>`Slot ${v+1}`),Ne=t.specializationId?i.specById.get(t.specializationId)??null:null,Y=ne.has("summary"),he=ne.has("overview"),B=Da(t.notes),L=Cn(je),te=ss(L,3),V=v=>(H.push(v),v),C=(v,A,z)=>{v.input.blocks.push(A),ze.set(A.id,z)};if(Y||he){const A=V({input:{sectionId:"cover",tocLabel:Y&&he?"Summary & overview":Y?"Summary & legality":"Party & overview",kind:Y?"summary":"overview",blocks:[]},kind:Y?"summary":"overview",extraClass:he?"plan-sheet-overview":void 0});if(C(A,{kind:"atomic",id:"cover-head",units:8.2},()=>{var j;const T=x.record,E=typeof((j=T==null?void 0:T.extras)==null?void 0:j.creatureCount)=="number"?Math.max(0,Math.min(6,T.extras.creatureCount)):t.party.filter(g=>!!g.creatureId).length,N=x.isShared&&E<6;return e.jsxs("header",{className:"plan-head pb-cover-head",children:[e.jsx(vo,{size:50,className:"pb-cover-seal is-ink",label:"Siralim Atlas playbook seal"}),e.jsxs("div",{className:"plan-head-top",children:[e.jsx("div",{className:"plan-doc-eyebrow",children:"Siralim Atlas — Playbook"}),e.jsxs("span",{className:"pb-updated-chip",children:["Updated ",ls(t.updatedAt),e.jsxs("span",{className:"sr-only",children:[" (build updated ",on(t.updatedAt),")"]})]})]}),e.jsx("h1",{className:"plan-title",children:t.name||"Untitled build"}),e.jsxs("div",{className:"plan-head-badges",children:[Ne?e.jsxs("span",{className:"plan-spec-pill",children:[e.jsx("span",{className:"plan-spec-pill-abbr","aria-hidden":"true",children:Ne.abbreviation||Ne.name.slice(0,2).toUpperCase()}),Ne.name,Ne.isChallenge&&e.jsx("em",{children:"Challenge"}),Ne.isNew2_0&&e.jsx("em",{children:"New in 2.0"}),Ne.starterAllowed&&e.jsx("em",{children:"Starter-eligible"})]}):t.specializationId?e.jsx("span",{className:"plan-pill-muted is-bad",children:"Unknown specialization"}):e.jsx("span",{className:"plan-pill-muted",children:"Any specialization"}),x.isShared&&e.jsxs(e.Fragment,{children:[x.isEdited?e.jsx("span",{className:"plan-pill-muted pb-edited-badge",children:x.badgeLabel}):e.jsxs(e.Fragment,{children:[e.jsxs("span",{className:"plan-pill-muted",children:["Shared build",je.stageLabel?` · ${je.stageLabel}`:""]}),x.approved&&e.jsxs("span",{className:"approved-badge",children:[e.jsx(Bo,{size:11,"aria-hidden":"true"})," Approved build",e.jsx("span",{className:"sr-only",children:" — reviewed and approved by the site owner"})]})]}),N&&e.jsxs("span",{className:"plan-pill-muted pb-partial-badge",children:["Partial party · ",E,"/6 creatures"]})]}),!x.isShared&&e.jsx("span",{className:"plan-pill-muted",children:"Saved build"})]}),e.jsx("p",{className:"plan-disclaimer",children:"Legality checked against 2.0 snapshot rules; combat figures from the deterministic Atlas simulator."})]})}),Y){const T=Ht(m),E=T.error>0,N=T.warning>0,j=e.jsx(e.Fragment,{children:e.jsxs("div",{className:"plan-legality-head",children:[E?e.jsx(Kn,{size:16,"aria-hidden":"true"}):N?e.jsx(Ia,{size:16,"aria-hidden":"true"}):e.jsx(Oa,{size:16,"aria-hidden":"true"}),e.jsx("strong",{children:E||N?`${T.error} error${T.error===1?"":"s"} · ${T.warning} warning${T.warning===1?"":"s"}`:"No legality issues"}),T.info>0&&e.jsxs("span",{className:"plan-legality-info",children:[T.info," note",T.info===1?"":"s"]})]})}),g=`plan-legality ${E?"is-error":N?"is-warn":"is-ok"}`;k.length===0?C(A,{kind:"atomic",id:"cover-legality",units:2.8},()=>e.jsx("div",{className:g,children:j})):C(A,{kind:"rows",id:"cover-legality",headerUnits:2.8,rowUnits:k.map(f=>1+_e(f.text,120)*.55)},f=>{const $=k.slice(f.rowStart??0,f.rowEnd??0);return e.jsxs("div",{className:g,children:[j,e.jsx("ul",{className:"plan-legality-list",children:$.map(b=>e.jsx("li",{className:`plan-issue is-${b.severity}`,children:e.jsx("span",{children:b.text})},b.key))})]})})}const z=a.totals;C(A,{kind:"atomic",id:"cover-strip",units:9.6},()=>{const T=[{key:"creatures",label:"Creatures",value:ge(z.creatures)},{key:"fusions",label:"Fusions",value:ge(z.fusions)},{key:"brimstone",label:"Brimstone",value:ge(z.brimstone)},{key:"piety",label:"Piety",value:ge(z.piety)},{key:"cards",label:"Cards",value:ge(z.cards)},{key:"relics",label:"Relics",value:ge(z.relics)},{key:"anointments",label:"Anointments",value:ge(z.anointments)},{key:"guilds",label:"Guilds",value:ge(z.guildTargets)}];return e.jsxs("section",{className:"pb-cover-strip","aria-label":"Party sprites and build totals",children:[e.jsx("div",{className:"pb-sprite-strip",children:t.party.map((E,N)=>{const j=E.creatureId?i.creatureById.get(E.creatureId)??null:null,g=E.fusionId?i.creatureById.get(E.fusionId)??null:null,f=Pn(E,i)||(j==null?void 0:j.klass);return e.jsxs("div",{className:`pb-sprite-slot${j?"":" is-empty"}`,"data-slot":N+1,children:[j?e.jsx(La,{name:j.name,sprite:j.sprite,klass:f,size:"sm"}):e.jsx("span",{className:"pb-sprite-empty","aria-hidden":"true",children:"+"}),e.jsxs("span",{className:"pb-sprite-slot-label",children:["Slot ",N+1]}),e.jsx("span",{className:"pb-sprite-slot-name",children:j?`${j.name}${g?` + ${g.name}`:""}`:"Empty"})]},N)})}),e.jsx("div",{className:"pb-totals","aria-label":"Build totals",children:T.map(E=>e.jsxs("span",{className:"pb-total-chip",children:[e.jsx("em",{children:E.label}),e.jsx("strong",{children:E.value})]},E.key))})]})}),C(A,{kind:"atomic",id:"cover-provenance",units:2.6},()=>{const T=x.isShared?ts(je):"Saved build, using gameplay data from the installed 2.0 game files and the Siralim Wiki.",E=je.sourceUrl,N=je.plannerUrl,j=x.record,g=[];return E&&g.push(e.jsx("a",{href:E,target:"_blank",rel:"noreferrer noopener",children:"Source"},"source")),N&&g.push(e.jsx("a",{href:N,target:"_blank",rel:"noreferrer noopener",children:"Planner link"},"planner")),x.isEdited&&j&&g.push(e.jsx(Qt,{to:`/shared/${encodeURIComponent(j.slug)}`,children:"View approved build"},"approved")),e.jsxs("p",{className:"plan-origin",children:[e.jsx("strong",{children:"Where this build comes from:"})," ",T,".",x.isEdited&&e.jsxs(e.Fragment,{children:[" ",e.jsx("span",{className:"pb-edited-note",children:"Locally edited copy — original approved plan unchanged."})]}),g.length>0&&e.jsxs(e.Fragment,{children:[" ",e.jsx("span",{className:"plan-origin-links",children:g.map((f,$)=>e.jsxs(M.Fragment,{children:[$>0&&" · ",f]},$))})]})]})});const R=Math.max(1,o.sections.filter(T=>T==="summary"||T==="overview"?!0:T==="route"?a.phases.length>0:T==="shopping"?a.shopping.length>0:T==="sources"?o.detail.sources!=="off":!0).length-1);if(C(A,{kind:"atomic",id:"cover-contents",units:2.2+R*1.05},(T,E)=>e.jsxs("nav",{className:"pb-toc","aria-label":"Contents",children:[e.jsx("h2",{className:"pb-cover-h2",children:"Contents"}),e.jsx("ol",{className:"pb-toc-list",children:E.toc.map(N=>e.jsx("li",{children:e.jsxs("button",{type:"button",className:"pb-toc-row","data-section":N.sectionId,"data-page":N.page,onClick:()=>n.onJumpToSection(N.sectionId),children:[e.jsx("span",{className:"pb-toc-label",children:N.label}),e.jsx("span",{className:"pb-toc-dots","aria-hidden":"true"}),e.jsxs("span",{className:"pb-toc-page",children:["p. ",N.page]})]})},N.sectionId))})]})),te.length>0&&C(A,{kind:"atomic",id:"cover-pilot-key",units:2+te.reduce((T,E)=>T+1.1+_e(E.text,110)*.62,0)},()=>e.jsxs("section",{className:"pb-pilot-summary",children:[e.jsx("h2",{className:"pb-cover-h2",children:"Summary & piloting"}),e.jsx("div",{className:"pb-pilot-key-notes",children:te.map(T=>e.jsxs("div",{className:"pb-pilot-note",children:[e.jsx("span",{className:"plan-label",children:T.label}),e.jsx("p",{children:T.text})]},T.key))})]})),he){const T=de.map(({slot:b,i:S})=>{const O=b.creatureId?i.creatureById.get(b.creatureId)??null:null,P=b.fusionId?i.creatureById.get(b.fusionId)??null:null,Z=b.artifactTraitId?i.traitById.get(b.artifactTraitId)??null:null,be=b.nether.enabled?b.nether.traitIds.filter(Boolean).map(le=>{var fe;return((fe=i.traitById.get(le))==null?void 0:fe.name)??""}).filter(Boolean):[],xe=t.relics.find(le=>le.bearer===S&&le.relicId),Re=xe!=null&&xe.relicId?i.relicById.get(xe.relicId):null,Ee=b.artifact.typeId?i.artifactTypeById.get(b.artifact.typeId):null,G=Ee||b.artifact.tier>1?`${(Ee==null?void 0:Ee.name)??"Artifact"} · T${b.artifact.tier}${b.artifact.extraUpgrade?"+":""}`:"—",ee=[Z==null?void 0:Z.name,be.length?`Nether: ${be.join(", ")}`:""].filter(Boolean).join(" · ");return{i:S,creature:O?`${O.name}${P?` + ${P.name}`:""}`:"empty",artText:G,traitText:ee||"—",relic:Re?Re.name:"—"}});T.length===0?C(A,{kind:"atomic",id:"cover-overview-empty",units:2.4},()=>e.jsxs("div",{className:"pb-overview",children:[e.jsx("h2",{className:"pb-cover-h2",children:"At a glance"}),e.jsx("p",{className:"plan-none",children:"No creatures or gear planned in the six party slots yet."})]})):C(A,{kind:"rows",id:"cover-overview",headerUnits:3.8,rowUnits:T.map(b=>1.05+_e(`${b.creature} ${b.artText} ${b.traitText} ${b.relic}`,130)*.35)},b=>{const S=T.slice(b.rowStart??0,b.rowEnd??0);return e.jsxs("div",{className:"pb-overview",children:[!b.continued&&e.jsx("h2",{className:"pb-cover-h2",children:"At a glance"}),e.jsxs("table",{className:"plan-overview-table",children:[e.jsx("thead",{children:e.jsxs("tr",{children:[e.jsx("th",{children:"Slot"}),e.jsx("th",{children:"Creature + fusion"}),e.jsx("th",{children:"Artifact"}),e.jsx("th",{children:"Trait / Nether"}),e.jsx("th",{children:"Relic"})]})}),e.jsx("tbody",{children:S.map(O=>e.jsxs("tr",{children:[e.jsx("td",{className:"plan-num","data-label":"Slot",children:O.i+1}),e.jsx("td",{"data-label":"Creature",children:O.creature==="empty"?e.jsx("span",{className:"plan-muted-inline",children:"empty"}):e.jsx("strong",{children:O.creature})}),e.jsx("td",{"data-label":"Artifact",children:O.artText}),e.jsx("td",{"data-label":"Traits",children:O.traitText}),e.jsx("td",{"data-label":"Relic",children:O.relic})]},O.i))})]})]})}),de.length>0&&$e.length>0&&C(A,{kind:"atomic",id:"cover-empty-slots",units:1.4},()=>e.jsxs("p",{className:"plan-empty-slots",children:["Empty slots (",$e.length," of 6): ",$e.join(", "),"."]}));const E=bn(t,s).map(({perk:b})=>b.name),N=a.totals.perkPoints,j=t.anointments.map(b=>{var S;return((S=i.perkById.get(b))==null?void 0:S.name)??b}),g=t.relics.filter(b=>b.relicId).map(b=>{var S;return`${((S=i.relicById.get(b.relicId))==null?void 0:S.name)??"?"} (rank ${b.rank})`}),f=Object.entries(t.cardTargets).filter(([,b])=>b>0).map(([b,S])=>{var O;return`${((O=i.cardById.get(b))==null?void 0:O.family)??b} T${S}`}).join(", "),$=Object.entries(t.guildTargets).filter(([,b])=>b>0).map(([b,S])=>{var O;return`${((O=s.reference.guilds.find(P=>P.id===b))==null?void 0:O.name)??b} rank ${S}`}).join(", ");C(A,{kind:"atomic",id:"cover-overview-team",units:6.2},()=>e.jsxs("div",{className:"plan-overview-team",children:[e.jsxs("span",{children:[e.jsx("strong",{children:"Specialization"})," ",Ne?Ne.name:"Any specialization"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Perks"})," ",E.length?`${E.length} chosen · ${ge(N)} pts${E.length?` · ${E.slice(0,5).join(", ")}`:""}`:"none"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Anointments"})," ",j.length?j.join(", "):"none"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Relics"})," ",g.length?g.join(", "):"none"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Card targets"})," ",f||"none"]}),e.jsxs("span",{children:[e.jsx("strong",{children:"Guild targets"})," ",$||"none"]})]}))}}if(ne.has("slots")){const v=V({input:{sectionId:"slots",tocLabel:"Party slots",kind:"slot",blocks:[]},kind:"slot"});if(de.length===0)C(v,{kind:"atomic",id:"slots-empty",units:2.4},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("h2",{children:"Party slots"}),e.jsx("p",{className:"plan-none",children:"No creatures or gear planned in the six party slots yet."})]}));else if(o.detail.slots==="compact"){C(v,{kind:"atomic",id:"slots-intro",units:2.8},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Party checklist"}),e.jsx("h2",{children:"Party slots"}),e.jsx("p",{children:"Filled slots only."})]}));const A=de.map(({slot:z,i:R})=>{const T=z.gems.filter(f=>f.spellId!=null||f.tier!==1||f.propertyIds.some(Boolean)).length,E=!!z.artifact.typeId||z.artifact.tier!==1||z.artifact.extraUpgrade||z.artifact.spellSlotId!=null||z.artifact.statSlots.some(Boolean)||z.artifact.trickSlots.some(Boolean)||z.artifactTraitId!=null,N=z.nether.enabled||z.nether.traitIds.some(Boolean)||z.nether.spellIds.some(Boolean)||z.nether.extraGemSlots>0||!!ue(t,Pe("nether",R)).trim(),j=!!(z.creatureId||z.fusionId||z.artifactTraitId||z.nether.traitIds.some(Boolean)),g=[ue(t,Pe("slot",R)),ue(t,Pe("artifact",R)),ue(t,Pe("gems",R))].filter(f=>f.trim()).length;return 4.6+(j?1:0)+(E?1.4:0)+(N?1:0)+T*.8+g*.8});C(v,{kind:"rows",id:"slots-compact",headerUnits:0,rowUnits:A},z=>e.jsx("div",{className:"pb-compact-slots",children:de.slice(z.rowStart??0,z.rowEnd??0).map(({slot:R,i:T})=>e.jsx(yi,{slot:R,slotIndex:T,build:t,data:s,index:i},T))}))}else de.forEach(({slot:A,i:z},R)=>{A.creatureId&&i.creatureById.get(A.creatureId);const T=A.gems.filter(j=>j.spellId!=null||j.tier!==1||j.propertyIds.some(Boolean)).length,E=[ue(t,Pe("slot",z)),ue(t,Pe("artifact",z)),ue(t,Pe("nether",z)),ue(t,Pe("gems",z))].filter(j=>j.trim()).length,N=26+(A.artifact.typeId||A.artifact.tier>1||A.artifact.statSlots.some(Boolean)||A.artifact.trickSlots.some(Boolean)?14:2)+T*1.7+(A.nether.enabled||A.nether.traitIds.some(Boolean)?7:0)+E*2;C(v,{kind:"atomic",id:`slot-${z}`,units:N,breakBefore:R>0},()=>e.jsx("div",{className:"plan-slots",children:e.jsx(xi,{slot:A,slotIndex:z,build:t,data:s,index:i})}))})}if(ne.has("team")){const v=V({input:{sectionId:"team",tocLabel:"Team rules",kind:"team",blocks:[]},kind:"team"});if(o.preset==="compact"||o.detail.slots==="compact"){const A=1+(Ne?1:0)+(Object.values(t.perkRanks||{}).some(z=>z>0)?1:0)+(t.anointments.length?1:0)+(t.relics.some(z=>z.relicId)?1:0)+(Object.values(t.cardTargets||{}).some(z=>z>0)?1:0)+(Object.values(t.guildTargets||{}).some(z=>z>0)?1:0)+((((Oe=t.macros)==null?void 0:Oe.length)??0)>0?1:0);C(v,{kind:"atomic",id:"team-compact",units:3.2+A*1.7},()=>e.jsxs("div",{className:"pb-team-compact-wrap",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Team rules"}),e.jsx("h2",{children:"Team rules summary"}),e.jsx(Ii,{build:t,data:s,index:i})]}))}else{C(v,{kind:"atomic",id:"team-intro",units:2.6},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Team rules"}),e.jsx("h2",{children:"Team rules & reference"})]}));const A=bn(t,s).map(f=>f.perk),z=t.relics.reduce((f,$)=>{const b=$.relicId?i.relicById.get($.relicId):null;return f+(b?b.ranks.filter(S=>S.rank<=$.rank).length:0)},0),R=Object.entries(t.cardTargets).filter(([,f])=>f>0).reduce((f,[$,b])=>{const S=i.cardById.get($);return f+(S?S.tiers.filter(O=>O.tier<=Math.round(b)).length:1)},0),T=[{id:"team-spec",units:6.5+_e((Ne==null?void 0:Ne.description)??"",120)*.7,render:()=>e.jsx(ki,{build:t,data:s,index:i})},{id:"team-perks",units:6+A.reduce((f,$)=>f+2.4+_e($.text,80)*.55,0),render:()=>e.jsx(vi,{build:t,data:s,index:i})},{id:"team-anoint",units:6+t.anointments.reduce((f,$)=>{var b;return f+2.1+_e(((b=i.perkById.get($))==null?void 0:b.text)??"",80)*.5},0),render:()=>e.jsx(ji,{build:t,data:s,index:i})},{id:"team-relics",units:6+z*1.25+t.relics.length*1.8,render:()=>e.jsx(Ni,{build:t,data:s,index:i})},{id:"team-cards",units:6+R*1.35+Object.values(t.cardTargets).filter(f=>f>0).length*1.2,render:()=>e.jsx($i,{build:t,index:i})},{id:"team-guilds",units:6+Object.values(t.guildTargets).filter(f=>f>0).length*2.3,render:()=>e.jsx(Si,{build:t,data:s})},{id:"team-macros",units:6+(t.macros??[]).reduce((f,$)=>f+2.4+$.lines.length*1.15,0),render:()=>e.jsx(zi,{build:t,data:s,index:i})}],E=T.slice(0,3),N=T.slice(3),j=E.reduce((f,$)=>f+$.units,0),g=N.reduce((f,$)=>f+$.units,0);C(v,{kind:"atomic",id:"team-first-half",units:j},()=>e.jsx(e.Fragment,{children:E.map(f=>e.jsx(M.Fragment,{children:f.render()},f.id))})),C(v,{kind:"atomic",id:"team-second-half",units:g,breakBefore:!0},()=>e.jsx(e.Fragment,{children:N.map(f=>e.jsx(M.Fragment,{children:f.render()},f.id))}))}}if(ne.has("route")&&a.phases.length>0){const v=V({input:{sectionId:"route",tocLabel:"Acquisition route",kind:"route",blocks:[]},kind:"route"});C(v,{kind:"atomic",id:"route-intro",units:3.2},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Acquisition route"}),e.jsx("h2",{children:"Acquisition route"}),e.jsx("p",{children:"Follow in order; tick steps on screen as progress is made."})]}));const A=new Set(ae.steps),z=[];for(const R of a.phases){const T=_.phases.find(N=>N.phaseId===R.meta.id)??{phaseId:R.meta.id,title:R.meta.title,band:R.meta.band,total:R.steps.length,done:0,pct:0,keys:[]},E=[];R.steps.forEach((N,j)=>{const g=r.steps.find(b=>b.phaseId===R.meta.id&&b.stepIndex===j),f=(g==null?void 0:g.key)??`step:${R.meta.id}:${N.kind}:${N.id}`,$=(g==null?void 0:g.number)??0;o.hideCompleted&&A.has(f)||E.push({step:N,key:f,number:$})}),E.length>0&&z.push({phase:R,items:E,phaseProgress:T})}z.length===0&&o.hideCompleted&&C(v,{kind:"atomic",id:"route-all-done",units:2},()=>e.jsx("p",{className:"plan-none",children:"All acquisition route steps are checked off."}));for(const{phase:R,items:T,phaseProgress:E}of z)C(v,{kind:"rows",id:`route-${R.meta.id}`,headerUnits:4.1,rowUnits:T.map(({step:j})=>1.25+(j.title.length>52?.7:0)+(j.where||j.cost||j.gate?.45:0))},j=>{const g=T.slice(j.rowStart??0,j.rowEnd??0);return e.jsxs("div",{className:"pb-route-block",children:[e.jsxs("div",{className:"pb-phase-head",children:[e.jsxs("div",{className:"pb-phase-title",children:[e.jsx("span",{className:"pb-phase-band",children:R.meta.band}),e.jsxs("h3",{children:[R.meta.title,j.continued?" (continued)":""]})]}),!j.continued&&e.jsx("p",{className:"pb-phase-summary",children:R.meta.summary}),!j.continued&&R.meta.milestones.length>0&&e.jsx("p",{className:"pb-milestones",children:R.meta.milestones.join(" · ")}),e.jsxs("div",{className:"pb-phase-progress","aria-label":`${R.meta.title} progress: ${E.done} of ${E.total} done`,children:[e.jsxs("span",{className:"pb-phase-progress-text",children:[E.done,"/",E.total," done · ",E.pct,"%"]}),e.jsx("span",{className:"pb-progress-track","aria-hidden":"true",children:e.jsx("span",{className:"pb-progress-fill",style:{width:`${E.pct}%`}})})]})]}),e.jsx("ol",{className:"pb-steps",children:g.map(({step:f,key:$,number:b})=>{const S=A.has($);return e.jsxs("li",{className:`pb-step-row${S?" is-done":""}`,id:ea("step",$),"data-check-key":$,tabIndex:0,onClick:()=>n.onToggleStep($),children:[e.jsx("button",{type:"button",role:"checkbox","aria-checked":S,"aria-label":`${S?"Uncheck":"Check"} step ${b}: ${f.title}`,className:`pb-check${S?" is-done motion-check-stamp":""}`,onClick:O=>{O.stopPropagation(),n.onToggleStep($)},children:S&&e.jsx(zt,{size:11,"aria-hidden":"true"})}),e.jsx("span",{className:"pb-step-no",children:b}),e.jsxs("span",{className:"pb-step-main",children:[e.jsx("strong",{children:f.title}),(f.where||f.cost||f.gate)&&e.jsxs("span",{className:"pb-step-meta",children:[f.where&&e.jsx("span",{children:f.where}),f.cost&&e.jsx("span",{children:f.cost}),f.gate&&e.jsx("span",{children:f.gate})]})]})]},$)})})]})})}if(ne.has("shopping")&&a.shopping.length>0){const v=V({input:{sectionId:"shopping",tocLabel:"Shopping list",kind:"shopping",blocks:[]},kind:"shopping"});C(v,{kind:"atomic",id:"shopping-intro",units:3},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Shopping list"}),e.jsx("h2",{children:"Shopping list"}),e.jsx("p",{children:"Requirements by source."})]}));const A=new Set(ae.shop),z=o.preset==="full";let R=!1;for(const T of a.shopping){const E=T.items.map((N,j)=>{const f=(r.shopKeyByCategory.get(T.category)??[])[j]??`${T.category}|${N.id}`;return{item:N,key:f}}).filter(({key:N})=>!(o.hideCompleted&&A.has(N)));E.length!==0&&(R=!0,C(v,{kind:"rows",id:`shop-${T.category}`,headerUnits:2.1,rowUnits:E.map(({item:N})=>1.25+_e(`${N.where} ${N.cost??""} ${z?N.note??"":""}`,95)*.45)},N=>{const j=E.slice(N.rowStart??0,N.rowEnd??0);return e.jsxs("div",{className:"pb-shop-block",children:[e.jsxs("h3",{className:"pb-shop-cat",children:[T.category,N.continued?" (continued)":""," ",e.jsxs("span",{children:[T.items.length," item",T.items.length===1?"":"s"]})]}),e.jsx("ul",{className:"pb-shop-list",children:j.map(({item:g,key:f})=>{const $=A.has(f);return e.jsxs("li",{className:`pb-shop-row${$?" is-done":""}`,id:ea("shop",f),"data-check-key":f,tabIndex:0,onClick:()=>n.onToggleShop(f),children:[e.jsx("button",{type:"button",role:"checkbox","aria-checked":$,"aria-label":`${$?"Uncheck":"Check"} shopping item ${g.name}`,className:`pb-check${$?" is-done motion-check-stamp":""}`,onClick:b=>{b.stopPropagation(),n.onToggleShop(f)},children:$&&e.jsx(zt,{size:11,"aria-hidden":"true"})}),e.jsx("span",{className:"pb-shop-name",children:g.name}),e.jsx("span",{className:"pb-shop-qty",children:g.qty}),e.jsxs("span",{className:"pb-shop-where",children:[g.where,g.cost?` · ${g.cost}`:"",z&&g.note?` — ${g.note}`:""]})]},f)})})]})}))}!R&&o.hideCompleted&&C(v,{kind:"atomic",id:"shopping-all-done",units:2},()=>e.jsx("p",{className:"plan-none",children:"All shopping items are checked off."}))}if(ne.has("sources")&&o.detail.sources!=="off"){const v=[...c.party.flatMap(A=>A.items),...c.team];if(v.length>0){const A=o.detail.sources,z=Ci(v),R=v.filter(j=>j.claims.length===0).length,T=z.size,E=V({input:{sectionId:"sources",tocLabel:A==="index"?"Sources & citations":"Sources & evidence",kind:"sources",blocks:[]},kind:"sources"});C(E,{kind:"atomic",id:"sources-intro",units:3},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Sources"}),e.jsx("h2",{children:A==="index"?"Sources & citations":"Sources & evidence"}),e.jsx("p",{children:A==="index"?`${T} unique citation${T===1?"":"s"} across ${v.length} item${v.length===1?"":"s"} · ${R} item${R===1?"":"s"} with unknown source.`:`${R} of ${v.length} item${v.length===1?"":"s"} with unknown source.`})]}));const N=[...c.party.map(j=>({key:`slot-${j.slotIndex}`,heading:j.heading,items:j.items})).filter(j=>j.items.length>0),...c.team.length>0?[{key:"team",heading:"Team & rules",items:c.team}]:[]];if(A==="index")for(const j of N)C(E,{kind:"rows",id:`src-index-${j.key}`,headerUnits:2.3,rowUnits:j.items.map(g=>{const f=g.claims.map($=>`${$.label} ${$.cost??""} ${$.prerequisites??""} ${$.evidence??""}`).join(" ");return 1.4+g.claims.length*1.3+_e(f,100)*.75})},g=>{const f=j.items.slice(g.rowStart??0,g.rowEnd??0);return e.jsxs("div",{className:"plan-source-group",children:[e.jsxs("h3",{className:"plan-source-group-title",children:[j.heading,g.continued?" (continued)":""]}),f.map(($,b)=>e.jsx(Ti,{item:$,citationNumbers:z},`${$.key}-${g.rowStart??0}-${b}`))]})});else for(const j of N){C(E,{kind:"atomic",id:`src-full-head-${j.key}`,units:2},()=>e.jsx("h3",{className:"plan-source-group-title",children:j.heading}));for(const g of j.items){const f=g.claims,$=`src-full-${j.key}-${g.key}`;if(f.length===0){C(E,{kind:"atomic",id:$,units:2.6},()=>e.jsxs("div",{className:"plan-source-item is-full",tabIndex:0,children:[e.jsx("h4",{className:"plan-source-item-title",children:g.title}),e.jsx("p",{className:"plan-muted-line plan-source-unknown",children:"Unknown — no source recorded for this item in the 2.0 snapshot."})]}));continue}C(E,{kind:"rows",id:$,headerUnits:2.4,rowUnits:f.map(b=>5.2+_e(`${b.label} ${b.detail??""} ${b.location??""} ${b.cost??""} ${b.prerequisites??""} ${b.evidenceUrl??""}`,74)*1.08)},b=>{const S=f.slice(b.rowStart??0,b.rowEnd??0);return e.jsxs("div",{className:"plan-source-item is-full",tabIndex:0,children:[e.jsxs("h4",{className:"plan-source-item-title",children:[g.title,b.continued?" (continued)":""]}),e.jsx("div",{className:"source-list pb-full-claim-list",children:S.map((O,P)=>e.jsx(Pi,{claim:O,data:s},`${O.kind}-${b.rowStart??0}-${P}`))})]})})}}}}if(ne.has("commentary")&&L.length>0){const v=V({input:{sectionId:"commentary",tocLabel:"Author commentary & macros",kind:"commentary",blocks:[]},kind:"commentary"});C(v,{kind:"atomic",id:"commentary-intro",units:3.1},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Author commentary"}),e.jsx("h2",{children:"Author commentary & macros"}),e.jsx("p",{children:"Strategy, combos, priorities, matchups."})]}));const A=mi(L);C(v,{kind:"rows",id:"commentary-rows",headerUnits:1.9,rowUnits:A.rowUnits},z=>{const R=A.rows.slice(z.rowStart??0,z.rowEnd??0);return e.jsxs("div",{className:"pb-commentary",children:[e.jsx("h3",{className:"pb-subhead pb-commentary-head",children:z.continued?"Author commentary & macros (continued)":"Author notes"}),R.map((T,E)=>e.jsx("div",{className:`pb-commentary-row pb-commentary-${T.kind}`,children:T.items.map(N=>e.jsxs("div",{className:"pb-commentary-item",children:[e.jsxs("span",{className:"plan-label",children:[N.label,N.continued?" (continued)":""]}),e.jsx("p",{children:N.text})]},N.key))},`${z.rowStart??0}-${E}`))]})})}if(ne.has("notes")){const v=V({input:{sectionId:"notes",tocLabel:"Build notes & optimizer record",kind:"notes",blocks:[]},kind:"notes"});C(v,{kind:"atomic",id:"notes-intro",units:2.8},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Notes"}),e.jsx("h2",{children:"Build notes & optimizer record"})]})),C(v,{kind:"atomic",id:"notes-editor",units:1.8},()=>e.jsx(Dt,{notes:t.notes,onSave:n.onSaveNotes,readOnlyHint:"Saved with the build."})),B.localParagraphs.length>0&&C(v,{kind:"rows",id:"notes-local",headerUnits:2.1,rowUnits:B.localParagraphs.map(A=>.8+_e(A,105)*.7)},A=>{const z=B.localParagraphs.slice(A.rowStart??0,A.rowEnd??0);return e.jsxs("div",{className:"pb-note-block",children:[e.jsxs("h3",{children:["Build notes",A.continued?" (continued)":""]}),z.map((R,T)=>e.jsx("p",{children:R},T))]})}),B.optimizerLines.length>0&&C(v,{kind:"rows",id:"notes-optimizer",headerUnits:2.2,rowUnits:B.optimizerLines.map(A=>.8+_e(A,100)*.6)},A=>{const z=B.optimizerLines.slice(A.rowStart??0,A.rowEnd??0);return e.jsxs("div",{className:"pb-note-block pb-optimizer-record",children:[e.jsxs("h3",{children:["Optimizer record",A.continued?" (continued)":""]}),e.jsx("ul",{className:"pb-optimizer-list",children:z.map((R,T)=>e.jsx("li",{children:R},T))})]})}),B.localParagraphs.length===0&&B.optimizerLines.length===0&&C(v,{kind:"atomic",id:"notes-empty",units:1.8},()=>e.jsx("p",{className:"plan-none",children:"No local build notes yet."}))}if(ne.has("pilot")){const v=V({input:{sectionId:"pilot",tocLabel:"Pilot notes",kind:"pilot",blocks:[]},kind:"pilot"});C(v,{kind:"atomic",id:"pilot-intro",units:2.6},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Pilot notes"}),e.jsx("h2",{children:"Pilot notes"})]}));const A=!Y&&L.length>0;L.length>0&&A&&C(v,{kind:"rows",id:"pilot-shared",headerUnits:1.8,rowUnits:L.map(z=>.9+_e(z.text,95)*.6)},z=>{const R=L.slice(z.rowStart??0,z.rowEnd??0);return e.jsxs("section",{className:"pb-pilot-summary",children:[e.jsx("h3",{className:"pb-cover-h2",children:"Shared summary & piloting"}),e.jsx("div",{className:"pb-pilot-more-list",children:R.map(T=>e.jsxs("div",{className:"pb-pilot-more-item",children:[e.jsx("span",{className:"plan-label",children:T.label}),e.jsx("p",{children:T.text})]},T.key))})]})}),B.localParagraphs.length>0&&C(v,{kind:"atomic",id:"pilot-custom-notes",units:1.8+B.localParagraphs.reduce((z,R)=>z+.8+_e(R,105)*.7,0)},()=>e.jsxs("div",{className:"pb-note-block",children:[e.jsx("h3",{children:"Custom pilot notes (from build notes)"}),B.localParagraphs.map((z,R)=>e.jsx("p",{children:z},R))]})),ne.has("notes")?C(v,{kind:"atomic",id:"pilot-notes-link",units:1},()=>e.jsx("p",{className:"plan-muted-line",children:"Build notes are editable inline in the Notes section and Workbench."})):C(v,{kind:"atomic",id:"pilot-editor",units:1.8},()=>e.jsx(Dt,{notes:t.notes,onSave:n.onSaveNotes,readOnlyHint:"Uses the build's Notes field."}))}if(ne.has("numbers")&&d){const v=d.expected,A=Array.isArray(v==null?void 0:v.combatants)?v.combatants:[];if(A.some(R=>R.side==="ally")){const R=V({input:{sectionId:"numbers",tocLabel:"Simulator & benchmarks",kind:"numbers",blocks:[]},kind:"numbers"}),T=v.waves!=null||v.clearTurns!=null,E=T||p.objective!=="clear"?p:{...p,kind:"fallback-dummy",objective:"dummy"},N=Qn(E),j=Wt(E.objectiveMode??h.objective),g=E.objective==="dummy"?"training dummy (no enemy turns)":Jt(j,E.survivalTurns??h.survivalTurns),f=_n(h.instability??0),$=Sa(h.difficulty??0),b=jo({data:s,index:i,targetRd:h.realmDepth,targetLevel:h.level,baseOptions:h}),S={damage:"Damage",ttk:"TTK",speed:"Speed",survivability:"Survive",worstSurvival:"Worst",control:"Control",consistency:"Reliability",acquisition:"Cost"},O=lo.map(D=>({id:D.id,label:D.label,optimizes:D.tagline,sacrifices:D.sacrifices,objectiveLabel:D.objective==="no-loss"?"No-loss objective":D.objective==="survival"?`Survive ${D.survivalTurns??5} turns`:null,weightSummary:Object.entries(D.weights).filter(([,X])=>typeof X=="number"&&Number.isFinite(X)&&Number(X)>0).map(([X,pe])=>`${S[X]??X} ${Math.round(Number(pe))}`).join(" · "),softCost:D.softCost,hardRd:D.hardRd})),P=go,Z=Array.isArray((Q=s.scenarios)==null?void 0:Q.scenarios)?s.scenarios.scenarios:[],be=(()=>{const D=new Map;for(const pe of Z)pe!=null&&pe.category&&D.set(pe.category,(D.get(pe.category)??0)+1);const X={realm:"Realm",story:"Story",nether:"Nether boss",gate:"Gate",master:"Master",falsegod:"False God"};return[...D.entries()].map(([pe,ie])=>({label:X[pe]??pe,count:ie}))})(),xe=T?v.waves??1:0,Re=T?v.wavesCleared??(v.clearTurns!=null?xe:0):0,Ee=v.clearTurns??v.ttkTurns,G=v.encounterHp??v.targetHp,ee=Array.isArray(v.perTurn)?v.perTurn:[],le=Array.isArray(v.breakdown)?v.breakdown.slice(0,8):[],fe=Array.isArray(v.log)?v.log:[],Be=T&&xe>1?Hi(ee,A,xe):[],ye=ns(d),oe=d.enemyCoverage,Ae=[...new Set([...p.warnings,...ye.warnings])],ke=[...new Set([...p.unmodeled??[],...ye.unmodeled])],K=(()=>{var X,pe,ie,Ze;const D=[];return(X=h.baseline)!=null&&X.guildBonuses&&D.push("Guild bonuses"),(pe=h.baseline)!=null&&pe.mastery&&D.push("Max Mastery"),(ie=h.baseline)!=null&&ie.knowledge&&D.push("Knowledge rank C"),(Ze=h.baseline)!=null&&Ze.personality&&D.push("Optimal Personality"),D.length?D.join(", "):"Neutral baselines"})(),ve=w!=null&&w.capturedAt?on(w.capturedAt):on(ce);C(R,{kind:"atomic",id:"num-head",units:4.8},()=>e.jsxs("div",{className:"pb-section-lead",children:[e.jsx("div",{className:"plan-kicker",children:"Section · Simulator & benchmarks"}),e.jsx("h2",{children:"Simulator & benchmarks"}),e.jsxs("p",{children:[N.label," — ",N.detail,". Objective: ",g,". Deterministic engine estimate; actual game results can differ."]}),e.jsx(Ai,{badges:N.badges})]})),C(R,{kind:"atomic",id:"num-strip",units:6.2},()=>e.jsxs("div",{className:"pb-sim-strip","aria-label":"Simulator settings",children:[e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Scenario"}),e.jsx("strong",{children:N.label})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Kind"}),e.jsx("strong",{children:E.kind})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Objective"}),e.jsx("strong",{children:g})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Horizon"}),e.jsxs("strong",{children:[h.horizon," turns"]})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Gear"}),e.jsx("strong",{children:h.gearMode==="max"?"Max gear":"Benchmark gear"})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Baselines"}),e.jsx("strong",{children:K})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Levels"}),e.jsxs("strong",{children:["Ally ",E.allyLevel," / Enemy ",E.enemyLevel]})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Realm Depth"}),e.jsx("strong",{children:E.realmDepth})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Difficulty"}),e.jsx("strong",{children:$})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Instability"}),e.jsx("strong",{children:f.level===0?"0 (Off)":`${f.level} / 5`})]}),e.jsxs("span",{className:"pb-sim-chip",children:[e.jsx("em",{children:"Captured"}),e.jsx("strong",{children:ve})]})]})),C(R,{kind:"atomic",id:"num-context",units:10.8},()=>e.jsxs("div",{className:"pb-v42-context",children:[e.jsx(Oi,{gearMode:h.gearMode,baselines:K.split(", "),horizon:h.horizon,level:E.allyLevel,difficultyLabel:$}),e.jsx(Mi,{meta:f})]})),C(R,{kind:"atomic",id:"num-metrics",units:10.2},()=>{var D,X,pe;return e.jsx(e.Fragment,{children:e.jsxs("div",{className:"pb-metrics",children:[T?e.jsxs(e.Fragment,{children:[e.jsxs("div",{children:[e.jsx("span",{children:"Damage to clear"}),e.jsx("strong",{children:sn(v.totalDamage)}),e.jsxs("em",{children:[sn(d.worst.totalDamage)," – ",sn(d.best.totalDamage)," bounds · target HP ",sn(v.targetHp)," / total ",sn(G)]})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Turns to clear"}),e.jsx("strong",{children:Ee!=null?`${Ee} turn${Ee===1?"":"s"}`:"Not cleared in horizon"}),e.jsxs("em",{children:[Re,"/",xe," wave",xe===1?"":"s"," cleared · ",ge(v.enemyHpRemainingPct),"% enemy HP left"]})]})]}):e.jsxs(e.Fragment,{children:[e.jsxs("div",{children:[e.jsx("span",{children:"Expected damage"}),e.jsx("strong",{children:sn(v.totalDamage)}),e.jsxs("em",{children:[sn(d.worst.totalDamage)," – ",sn(d.best.totalDamage)," bounds"]})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Time to kill"}),e.jsx("strong",{children:v.ttkTurns!=null?`${v.ttkTurns} turn${v.ttkTurns===1?"":"s"}`:"Not in horizon"}),e.jsxs("em",{children:["target HP ",sn(v.targetHp)]})]})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Team HP left"}),e.jsxs("strong",{children:[v.teamHpRemainingPct,"%"]}),e.jsxs("em",{children:["took ",sn(v.damageTaken)," · ",v.deaths," deaths"]})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Consistency"}),e.jsxs("strong",{children:[Math.round(d.worst.totalDamage/Math.max(1,v.totalDamage)*100),"%"]})]}),e.jsxs("div",{children:[e.jsx("span",{children:"Modeled coverage"}),e.jsxs("strong",{children:[((D=d.coverage)==null?void 0:D.pct)??0,"%"]}),e.jsxs("em",{children:[((X=d.coverage)==null?void 0:X.modeled)??0,"/",((pe=d.coverage)==null?void 0:pe.total)??0," effects"]})]})]})})}),le.length>0&&C(R,{kind:"atomic",id:"num-breakdown",units:2.6+le.length*1.16},()=>e.jsxs(e.Fragment,{children:[e.jsx("h3",{className:"pb-subhead",children:"Damage by source"}),e.jsx("div",{className:"pb-breakdown pb-v42-breakdown",children:le.map(D=>e.jsxs("div",{className:"pb-v42-break-row",children:[e.jsx("span",{children:D.source}),e.jsx("span",{className:"pb-v42-break-track","aria-hidden":"true",children:e.jsx("span",{style:{width:`${Math.max(2,Math.min(100,D.pct))}%`}})}),e.jsxs("em",{children:[sn(D.amount)," · ",D.pct,"%"]})]},D.source))})]})),ee.length>0&&(C(R,{kind:"atomic",id:"num-chart",units:15.5},()=>e.jsxs(e.Fragment,{children:[e.jsx("h3",{className:"pb-subhead",children:"HP across turns"}),e.jsx(Ri,{perTurn:ee,wavesTotal:xe,waveNums:Be})]})),C(R,{kind:"rows",id:"num-turns",headerUnits:2.3,rowUnits:ee.map(()=>1.25)},D=>{const X=ee.slice(D.rowStart??0,D.rowEnd??0);return e.jsxs(e.Fragment,{children:[e.jsxs("h3",{className:"pb-subhead",children:["Turn-by-turn",D.continued?" (continued)":""]}),e.jsxs("table",{className:"plan-overview-table pb-num-table",children:[e.jsx("thead",{children:e.jsxs("tr",{children:[e.jsx("th",{children:"Turn"}),xe>1&&e.jsx("th",{children:"Wave"}),e.jsx("th",{children:"Damage"}),e.jsx("th",{children:"Damage taken"}),e.jsx("th",{children:"Enemy HP"}),e.jsx("th",{children:"Team HP"})]})}),e.jsx("tbody",{children:X.map((pe,ie)=>{const Ze=(D.rowStart??0)+ie;return e.jsxs("tr",{children:[e.jsx("td",{children:pe.turn}),xe>1&&e.jsx("td",{children:Be[Ze]!=null?`Wave ${Be[Ze]}`:"—"}),e.jsx("td",{children:ge(pe.damage)}),e.jsx("td",{children:ge(pe.damageTaken)}),e.jsxs("td",{children:[pe.enemyHpRemainingPct,"%"]}),e.jsxs("td",{children:[pe.teamHpRemainingPct,"%"]})]},pe.turn)})})]})]})}));const Ue=((F=d.coverage)==null?void 0:F.ignored)??[],Je=(oe==null?void 0:oe.ignored)??[],Ye=!!oe&&(oe.total>0||Je.length>0);if(o.detail.coverage==="brief"){if(Ue.length>0||Ye||Ae.length>0||ke.length>0){const X=2.6+(Ue.length?1:0)+(Ye?1:0)+(Ae.length?1:0)+(ke.length?1:0);C(R,{kind:"atomic",id:"num-coverage",units:X},()=>e.jsxs("div",{className:"pb-coverage",children:[e.jsx("h3",{className:"pb-subhead",children:"Coverage summary"}),Ue.length>0&&e.jsxs("p",{className:"pb-cov-note",children:[e.jsx("strong",{children:"Unmodeled build effects:"})," ",Ue.slice(0,6).join(", "),Ue.length>6?` (+${Ue.length-6} more)`:"","."]}),Ye&&oe&&e.jsxs("p",{className:"pb-cov-note",children:[e.jsx("strong",{children:"Enemy coverage:"})," ",oe.pct,"% modeled (",oe.modeled,"/",oe.total,")",Je.length>0?` · unmodeled: ${Je.slice(0,4).join(", ")}${Je.length>4?` (+${Je.length-4} more)`:""}`:"","."]}),Ae.length>0&&e.jsxs("p",{className:"pb-cov-note",children:[e.jsx("strong",{children:"Scenario warnings:"})," ",Ae.slice(0,3).join(" · "),Ae.length>3?` (+${Ae.length-3} more)`:"","."]}),ke.length>0&&e.jsxs("p",{className:"pb-cov-note",children:[e.jsx("strong",{children:"Scenario unmodeled notes:"})," ",ke.slice(0,3).join(" · "),ke.length>3?` (+${ke.length-3} more)`:"","."]})]}))}}else{const D=[];D.push({key:"player-summary",strong:"Player effects:",text:`${((se=d.coverage)==null?void 0:se.modeled)??0}/${((J=d.coverage)==null?void 0:J.total)??0} modeled (${((Ie=d.coverage)==null?void 0:Ie.pct)??0}%)`}),Ue.forEach((X,pe)=>D.push({key:`ignored-${pe}`,strong:"Unmodeled build effect:",text:X})),Ye&&oe&&(D.push({key:"enemy-summary",strong:"Enemy coverage:",text:`${oe.pct}% modeled (${oe.modeled}/${oe.total})`}),Je.forEach((X,pe)=>D.push({key:`enemy-ignored-${pe}`,strong:"Unmodeled enemy effect:",text:X}))),Ae.forEach((X,pe)=>D.push({key:`warning-${pe}`,strong:"Scenario warning:",text:X})),ke.forEach((X,pe)=>D.push({key:`unmodeled-${pe}`,strong:"Scenario unmodeled:",text:X})),C(R,{kind:"rows",id:"num-coverage",headerUnits:2.2,rowUnits:D.map(X=>1+_e(X.text,95)*.65)},X=>{const pe=D.slice(X.rowStart??0,X.rowEnd??0);return e.jsxs("div",{className:"pb-coverage",children:[e.jsxs("h3",{className:"pb-subhead",children:["Coverage & unmodeled",X.continued?" (continued)":""]}),e.jsx("ul",{className:"pb-cov-list",children:pe.map(ie=>e.jsxs("li",{className:"pb-cov-note",children:[e.jsx("strong",{children:ie.strong})," ",ie.text]},ie.key))})]})})}if(C(R,{kind:"atomic",id:"num-ladder",units:16.5},()=>e.jsx(Ei,{ladder:b})),C(R,{kind:"atomic",id:"num-presets",units:3.2+Math.ceil(O.length/2)*5.6},()=>e.jsx(Ui,{presets:O,defaultId:P})),C(R,{kind:"atomic",id:"num-depth",units:19},()=>e.jsx(Li,{objectives:bo(),scenarioCount:Z.length,categoryCounts:be})),o.assumptions==="summary")C(R,{kind:"atomic",id:"num-assumptions",units:2.5+ye.summary.length*1.55},()=>e.jsxs("div",{className:"pb-assumptions-block",children:[e.jsx("h3",{className:"pb-subhead",children:"Modeled formulas & assumptions (summary)"}),e.jsx("ul",{className:"pb-assumptions",children:ye.summary.map((D,X)=>e.jsx("li",{children:D},X))}),e.jsx("p",{className:"pb-cov-note",children:"Set Assumptions to Full for registry-backed rules."})]}));else if(o.assumptions==="full"){C(R,{kind:"atomic",id:"num-assumptions-head",units:2.6},()=>e.jsxs("div",{className:"pb-section-lead pb-assumptions-head",children:[e.jsx("h3",{className:"pb-subhead",children:"Modeled formulas & assumptions (full appendix)"}),e.jsxs("p",{className:"pb-cov-note",children:["Categorized registry-backed modeling rules used by the deterministic simulator (",ye.totalCount," entries)."]})]}));for(const D of ye.full)C(R,{kind:"rows",id:`num-assumption-${D.category}`,headerUnits:2.2,rowUnits:D.entries.map(X=>2.1+_e(`${X.headline??""} ${X.headline&&X.headline!==X.text?X.text:""}`,92)*.8)},X=>{const pe=D.entries.slice(X.rowStart??0,X.rowEnd??0);return e.jsxs("div",{className:"pb-assumption-cat",children:[e.jsxs("h4",{className:"pb-subhead pb-assumption-cat-title",children:[D.label,X.continued?" (continued)":""]}),e.jsx("ul",{className:"pb-assumptions pb-assumption-list",children:pe.map(ie=>e.jsxs("li",{children:[e.jsx("strong",{children:ie.headline||ie.text}),ie.headline&&ie.headline!==ie.text&&e.jsxs(e.Fragment,{children:[" — ",ie.text]}),e.jsxs("span",{className:"pb-assumption-meta",children:[" (",es[ie.confidence]??ie.confidence," · ",ie.source,")"]})]},ie.id))})]})});ye.extras.length>0&&C(R,{kind:"rows",id:"num-assumption-extras",headerUnits:2,rowUnits:ye.extras.map(D=>1.6+_e(D,95)*.7)},D=>{const X=ye.extras.slice(D.rowStart??0,D.rowEnd??0);return e.jsxs("div",{className:"pb-assumption-cat",children:[e.jsxs("h4",{className:"pb-subhead pb-assumption-cat-title",children:["Additional simulation notes",D.continued?" (continued)":""]}),e.jsx("ul",{className:"pb-assumptions pb-assumption-list",children:X.map((pe,ie)=>e.jsx("li",{children:pe},ie))})]})})}o.detail.turnLog&&fe.length>0&&C(R,{kind:"rows",id:"num-turnlog",headerUnits:2.2,rowUnits:fe.map(D=>1.1+_e(D,100)*.65)},D=>{const X=fe.slice(D.rowStart??0,D.rowEnd??0);return e.jsxs("div",{className:"pb-turnlog-block",children:[e.jsxs("h3",{className:"pb-subhead",children:["Full turn log",D.continued?" (continued)":""]}),e.jsx("ol",{className:"pb-turnlog",start:(D.rowStart??0)+1,children:X.map((pe,ie)=>e.jsx("li",{children:pe},ie))})]})})}}if(H.length>0){const v=H[H.length-1],A=(()=>{var T,E,N,j;const R=[];return(T=h.baseline)!=null&&T.guildBonuses&&R.push("Guild bonuses"),(E=h.baseline)!=null&&E.mastery&&R.push("Max Mastery"),(N=h.baseline)!=null&&N.knowledge&&R.push("Knowledge rank C"),(j=h.baseline)!=null&&j.personality&&R.push("Optimal Personality"),R.length?R.join(", "):"Neutral baselines"})();C(v,{kind:"atomic",id:"colophon",units:7},()=>e.jsxs("section",{className:"pb-colophon","aria-label":"Colophon and metadata",children:[e.jsx("h2",{className:"pb-cover-h2",children:"Colophon & metadata"}),e.jsxs("dl",{className:"pb-colophon-list",children:[e.jsxs("div",{children:[e.jsx("dt",{children:"Build"}),e.jsxs("dd",{children:[t.name||"Untitled build"," · updated ",on(t.updatedAt)]})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Data snapshot"}),e.jsxs("dd",{children:[s.meta.snapshot," · game build ",s.meta.steamBuildId||"—"," · ruleset ",s.meta.ruleset||"2.0"]})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Snapshot"}),e.jsx("dd",{children:w!=null&&w.capturedAt?`Captured ${on(w.capturedAt)} (${w.source})`:"Captured when printing, sharing or exporting."})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Output"}),e.jsxs("dd",{children:[qn[o.preset].label," preset · ",o.pageSize==="letter"?"US Letter":"A4"," · ",o.margins==="narrow"?"9 mm narrow":"12 mm standard"," margins · ",o.colorMode==="ink"?"ink-friendly":"colour"," · assumptions ",o.assumptions]})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Simulator"}),e.jsxs("dd",{children:[u.label," (",p.kind,") · ",h.horizon," turns · ",h.gearMode==="max"?"max gear":"benchmark gear (T50 Artifact, max gems, no Relics/cards/Guilds/Nether)"," · ",A," · ally Lv ",p.allyLevel," / enemy Lv ",p.enemyLevel," · RD ",p.realmDepth," · Instability ",_n(h.instability??0).level===0?"0 (Off)":`${_n(h.instability??0).level} / 5`," · Difficulty ",Sa(h.difficulty??0)]})]}),e.jsxs("div",{children:[e.jsx("dt",{children:"Credits"}),e.jsx("dd",{children:"Siralim Atlas — deterministic simulator and Playbook · gameplay data from the installed 2.0 game files and the Siralim Wiki."})]})]})]}))}return{sections:H,renderers:ze}}function br(){const{id:n}=Vs(),t=Xs(),o=Qs(),{data:s,index:i}=Zs(),a=eo(n),{patchBuild:r}=no(),[c,m]=M.useState(()=>a?bt(a.id):{config:In(null),isOverride:!1}),k=c.config,[d,h]=M.useState({steps:[],shop:[]}),[p,u]=M.useState(null),[x,ae]=M.useState(null),[_,w]=M.useState(!1),[ce,H]=M.useState(!1),[ze,ne]=M.useState(!1),[je,de]=M.useState(""),[$e,Ne]=M.useState(!0),[Y,he]=M.useState(!1),[B,L]=M.useState(null),[te,V]=M.useState(!1),[C,Oe]=M.useState(!1),[Q,F]=M.useState(null),[se,J]=M.useState(()=>new Set),[Ie,v]=M.useState(0),A=Na("(max-width: 720px)"),z=Na("(min-width: 1180px)"),T=Na("print")||te||C,[E,N]=M.useState(!1),[j,g]=M.useState(!1),[f,$]=M.useState(33),[b,S]=M.useState(30),O=M.useMemo(()=>new Date().toISOString(),[n]),P=M.useRef(null),Z=M.useRef(null),be=M.useRef(null),xe=M.useRef(null),Re=M.useRef(null),Ee=M.useRef(null),G=M.useRef(null),ee=M.useRef([]),le=M.useRef(null),fe=M.useRef(()=>{}),Be=M.useRef(()=>{}),ye=M.useRef(33);ye.current=f,M.useEffect(()=>{if(!p)return;const l=window.setTimeout(()=>u(null),3200);return()=>window.clearTimeout(l)},[p]),M.useEffect(()=>{if(!x)return;const l=window.setTimeout(()=>ae(null),12e3);return()=>window.clearTimeout(l)},[x]),M.useEffect(()=>{if(!E)return;const l=y=>{$t(y)&&N(!1)};return document.addEventListener("keydown",l),()=>document.removeEventListener("keydown",l)},[E]),M.useEffect(()=>{if(!j)return;const l=U=>{$t(U)&&g(!1)},y=U=>{G.current&&!G.current.contains(U.target)&&g(!1)};return document.addEventListener("keydown",l),document.addEventListener("pointerdown",y),()=>{document.removeEventListener("keydown",l),document.removeEventListener("pointerdown",y)}},[j]),M.useEffect(()=>{A||g(!1)},[A]),M.useEffect(()=>{const l=()=>{try{ro.flushSync(()=>V(!0))}catch{V(!0)}},y=()=>V(!1);return window.addEventListener("beforeprint",l),window.addEventListener("afterprint",y),()=>{window.removeEventListener("beforeprint",l),window.removeEventListener("afterprint",y)}},[]),M.useEffect(()=>{if(!a)return;const l=document.title,y=()=>{document.title=a.name||"Untitled build"};return y(),window.addEventListener("beforeprint",y),()=>{window.removeEventListener("beforeprint",y),document.title=l}},[a==null?void 0:a.name]),M.useEffect(()=>{const l="pb-print-page-style";let y=document.getElementById(l);return y||(y=document.createElement("style"),y.id=l,document.head.appendChild(y)),y.textContent=`@page { size: ${k.pageSize==="letter"?"letter":"A4"} portrait; margin: 0; }`,()=>{const U=document.getElementById(l);U&&U.remove()}},[k.pageSize]);const oe=M.useMemo(()=>{try{return ao(ft(),a,s)}catch{return ft()}},[a,s]),Ae=M.useMemo(()=>Kt(oe,s,i),[oe,s,i]),ke=M.useMemo(()=>Qn(Ae),[Ae]),K=M.useMemo(()=>a?qt(a,s,i):null,[a,s,i]),ve=M.useMemo(()=>K?is(K):null,[K]),Ue=M.useMemo(()=>a?to(a,s,i):[],[a,s,i]),Je=M.useMemo(()=>Ki(Ue),[Ue]),Ye=M.useMemo(()=>a?ps(a,s,i):null,[a,s,i]),D=M.useMemo(()=>{if(!a||!k.sections.includes("numbers"))return null;try{return wo(a,s,i,oe,"playbook")}catch{return null}},[a,s,i,k.sections,oe]);M.useEffect(()=>{if(!a)return;m(bt(a.id));const l=Gi(a.id);L(l),J(new Set),w(!1),ae(null),F(null),N(!1),g(!1),le.current=null},[a==null?void 0:a.id]),M.useEffect(()=>{if(!a||!ve)return;const l=_o(ve),y=so(a.id,l);h(y)},[a==null?void 0:a.id,ve]),M.useEffect(()=>{fe.current=l=>{a&&h(xt(a.id,"steps",l))},Be.current=l=>{a&&h(xt(a.id,"shop",l))}},[a==null?void 0:a.id]);const X=M.useMemo(()=>a&&K?as(a,s,K.origin):{record:null,isShared:!1,isEdited:!1,approved:!1,badgeLabel:null},[a,s,K]),ie=M.useMemo(()=>K?Cn(K.origin):[],[K]).length>0,Ze=M.useMemo(()=>{if(!a)return!1;const l=Da(a.notes);return l.localParagraphs.length>0||l.optimizerLines.length>0},[a]),q=M.useMemo(()=>Yo(k,{hasBuildNotes:Ze,hasPilotNotes:ie,isOverride:c.isOverride}),[k,Ze,ie,c.isOverride]),He=q.sections,en=M.useMemo(()=>!K||!ve?{phases:[],doneSteps:0,totalSteps:0,doneShop:0,totalShop:0,doneTotal:0,totalTotal:0,pct:0}:Ho(K,ve,d),[K,ve,d]),ln=M.useMemo(()=>K&&ve?qo(ve,K,d):null,[K,ve,d]),pn=M.useMemo(()=>a?Jo((B==null?void 0:B.meta)??null,a,q):!1,[B,a,q]),Bn=M.useCallback(l=>{a&&(r(a.id,{notes:l},{coalesceKey:`notes:${a.id}`}),u("Build notes saved."))},[a,r]),wn=M.useCallback(l=>{const y=document.getElementById(`pb-section-${l}`);if(y){y.scrollIntoView({behavior:"smooth",block:"start"});return}const U=ee.current.find(re=>re.sectionId===l&&re.pageInSection===1)??ee.current.find(re=>re.sectionId===l);U&&F(U.key)},[]),fs=M.useCallback(()=>{if(!ln)return;const l=document.getElementById(ln.domId);if(l){l.scrollIntoView({behavior:"smooth",block:"center"}),l instanceof HTMLElement&&l.focus({preventScroll:!0});return}const y=ln.kind==="step"?"route":"shopping",U=ee.current.find(re=>re.sectionId===y);U?(le.current={domId:ln.domId,sectionId:y},F(U.key)):u("The next unchecked item is in a hidden section; enable Acquisition route or Shopping list to see it.")},[ln]),Te=M.useMemo(()=>{if(!a||!K||!ve||!Ye)return null;const y=(Ce=>{const Ve={build:a,config:Ce,data:s,index:i,guide:K,keyIndex:ve,sources:Ye,issues:Ue,groupedIssues:Je,simResult:D,simOptions:oe,simResolved:Ae,simSummary:ke,shared:X,progress:d,progressSummary:en,snapshotMeta:(B==null?void 0:B.meta)??null,generatedAt:O,onToggleStep:fe.current,onToggleShop:Be.current,onSaveNotes:Bn,onJumpToSection:wn},un=$a(Ve),xn=ka(Ce),yn=va(un.sections.map(kn=>kn.input),xn);return{built:un,plan:yn,cfg:Ce}})(q),U=ua(q,"compact"),re=ua(q,"full"),me=va($a({build:a,config:U,data:s,index:i,guide:K,keyIndex:ve,sources:Ye,issues:Ue,groupedIssues:Je,simResult:D,simOptions:oe,simResolved:Ae,simSummary:ke,shared:X,progress:d,progressSummary:en,snapshotMeta:(B==null?void 0:B.meta)??null,generatedAt:O,onToggleStep:fe.current,onToggleShop:Be.current,onSaveNotes:Bn,onJumpToSection:wn}).sections.map(Ce=>Ce.input),ka(U)),Se=va($a({build:a,config:re,data:s,index:i,guide:K,keyIndex:ve,sources:Ye,issues:Ue,groupedIssues:Je,simResult:D,simOptions:oe,simResolved:Ae,simSummary:ke,shared:X,progress:d,progressSummary:en,snapshotMeta:(B==null?void 0:B.meta)??null,generatedAt:O,onToggleStep:fe.current,onToggleShop:Be.current,onSaveNotes:Bn,onJumpToSection:wn}).sections.map(Ce=>Ce.input),ka(re)),an=new Map(y.built.sections.map(Ce=>[Ce.input.sectionId,Ce])),Un=new Map(y.plan.toc.map(Ce=>[Ce.sectionId,Ce.pageCount])),Ln={toc:y.plan.toc,totalPages:y.plan.pages.length,snapshotMeta:(B==null?void 0:B.meta)??null,generatedAt:O};return{pages:y.plan.pages.map(Ce=>{const Ve=an.get(Ce.sectionId),un=Un.get(Ce.sectionId)??1,xn=ci((Ve==null?void 0:Ve.input.tocLabel)??Ce.sectionId,Ce.pageInSection,un),yn=(Ve==null?void 0:Ve.kind)??Ce.kind,kn=Ce.blocks.map(cn=>{const Nn=y.built.renderers.get(cn.blockId),On=`${cn.blockId}-${cn.rowStart??"x"}-${cn.rowEnd??"x"}`;return e.jsx(M.Fragment,{children:Nn?Nn(cn,Ln):null},On)});return{key:Ce.key,sectionId:Ce.sectionId,kind:yn,extraClass:(Ve==null?void 0:Ve.extraClass)??"",label:xn,pageInSection:Ce.pageInSection,continued:Ce.continued,blocks:kn}}),toc:y.plan.toc,pageCount:y.plan.pages.length,compactCount:me.pages.length,fullCount:Se.pages.length}},[a,q,s,i,K,ve,Ye,Ue,Je,D,oe,Ae,ke,X,d,en,B==null?void 0:B.meta,O,Bn,wn]);M.useEffect(()=>{ee.current=((Te==null?void 0:Te.pages)??[]).map(l=>({key:l.key,sectionId:l.sectionId,pageInSection:l.pageInSection}))},[Te]);const ra=M.useCallback(()=>{const l=Ee.current;if(!l)return;const y=P.current,U=y?getComputedStyle(y).getPropertyValue("--pb-workspace-h"):"",re=Number.parseFloat(U),me=Number.isFinite(re)?re:34,Se=l.getBoundingClientRect().top+window.scrollY-(me+ye.current);window.scrollTo({top:Math.max(0,Se),behavior:"auto"})},[]);M.useEffect(()=>{Q&&ra()},[Q,ra]),M.useEffect(()=>{const l=Z.current;if(!l)return;const y=()=>{const re=Math.round(l.getBoundingClientRect().height);re>0&&$(me=>me===re?me:re)};y();let U=null;return typeof ResizeObserver<"u"&&(U=new ResizeObserver(y),U.observe(l)),window.addEventListener("resize",y),()=>{U==null||U.disconnect(),window.removeEventListener("resize",y)}},[a==null?void 0:a.id,!!B,pn,z]),M.useEffect(()=>{const l=Re.current;if(!l)return;const y=()=>{const re=Math.round(l.getBoundingClientRect().height);re>0&&S(me=>me===re?me:re)};y();let U=null;return typeof ResizeObserver<"u"&&(U=new ResizeObserver(y),U.observe(l)),window.addEventListener("resize",y),()=>{U==null||U.disconnect(),window.removeEventListener("resize",y)}},[a==null?void 0:a.id,Te==null?void 0:Te.pageCount,z,k.preset,k.pageSize]),M.useEffect(()=>{const l=le.current;if(!l||T)return;const y=document.getElementById(l.domId);if(y){le.current=null,window.requestAnimationFrame(()=>{y.scrollIntoView({behavior:"smooth",block:"center"}),y instanceof HTMLElement&&y.focus({preventScroll:!0})});return}const U=(Te==null?void 0:Te.pages)??[],re=Math.max(0,U.findIndex(Se=>Se.key===Q)),me=U.find((Se,an)=>an>re&&Se.sectionId===l.sectionId);me&&me.key!==Q?F(me.key):le.current=null},[Q,Te,T]);const qa=M.useCallback(l=>{if(!a)return;const y=In(l,q);m({config:y,isOverride:!0}),yt(a.id,y)},[a,q]),Qe=M.useCallback(l=>{const y=typeof l=="function"?l(q):{...q,...l};qa(y)},[q,qa]),xs=l=>{const y=He.includes(l)?He.filter(U=>U!==l):[...He,l];Qe(U=>({...U,sections:St(y,U.sections)}))},Ka=(l,y)=>{const U=He.indexOf(l),re=U+y;if(U<0||re<0||re>=He.length)return;const me=[...He];[me[U],me[re]]=[me[re],me[U]],Qe(Se=>({...Se,sections:St(me,Se.sections)}))},An=l=>{Qe(y=>ua(y,l))},Wa=()=>{if(!a)return;const l=mo();m({config:l,isOverride:!1}),yt(a.id,null),u("Using the global default for this build.")},hn=M.useCallback(l=>{if(!a)return null;const y=Ft(a),U=In(Ft(q),q),me={meta:Mt({build:y,config:U,data:s,simOptions:oe,resolvedSim:Ae,simSummary:{label:ke.label,detail:ke.detail},source:l}),build:y,config:U};return L(me),_i(a.id,me),v(Se=>Se+1),me},[a,q,s,oe,Ae,ke]),Ja=()=>{B&&(hn(B.meta.source),u("Snapshot refreshed from the current build."))},ys=()=>{if(!a)return;const l=d;po(a.id),h({steps:[],shop:[]}),ae(l),w(!1),u("All check-offs reset.")},Ya=()=>{!a||!x||(co(a.id,x),h(x),ae(null),u("Check-offs restored."))},la=(l,y)=>a?ti(a,s,i,Ue,{config:q,matchSelection:l,guide:K,simResult:D,simOptions:oe,progress:d,snapshotMeta:y}):"",ks=async()=>{if(!a)return;const l=hn("markdown");await new Promise(y=>setTimeout(y,0)),de(la($e,(l==null?void 0:l.meta)??null)),he(!1),ne(!0)},pa=l=>a?Mt({build:a,config:q,data:s,simOptions:oe,resolvedSim:Ae,simSummary:{label:ke.label,detail:ke.detail},source:l}):null,vs=()=>{if(!a)return;hn("markdown");const l=la($e,pa("markdown"));ii(a,l),u("Markdown downloaded (.playbook.md).")},ws=async()=>{var y;if(!a)return;const l=hn("html");Oe(!0);try{await Gt();const U=((y=xe.current)==null?void 0:y.querySelector(".plan-sheet-wrap"))??xe.current,re=U?U.outerHTML:"",me=gi({title:`${a.name||"Siralim Atlas build"} — Playbook`,bodyHtml:re,css:`${Fi}
${Di}`,pageSize:q.pageSize,margins:q.margins,colorMode:q.colorMode,printTicks:q.detail.printTicks,capturedAt:(l==null?void 0:l.meta.capturedAt)??null,buildUpdatedAt:a.updatedAt});ri(a,me),u("Standalone Playbook HTML downloaded (.playbook.html).")}finally{Oe(!1)}},js=()=>{if(!a)return;const l=hn("json"),y=uo(a,s);oi(y,q,(l==null?void 0:l.meta)??pa("json")),u("Playbook bundle downloaded (.playbook.json).")},Ns=l=>{if(l==="markdown"){vs(),he(!1);return}if(l==="html"){he(!1),ws();return}js(),he(!1)},Va=async()=>{a&&(hn("print"),V(!0),await Gt(),window.print(),window.setTimeout(()=>V(!1),250))},Xa=async()=>{a&&(hn("share"),g(!1),he(!1),H(!0))},$s=oo(o,l=>{var Un,Ln,da,Ce,Ve,un,xn,yn,kn,cn,Nn,On,rt,lt,pt,ct,dt,mt;if(l.closest("input,textarea,select,label"))return null;const y=l.closest(".pb-toc-row[data-section]");if(y){const qe=y.dataset.section??"",Xe=((Ln=(Un=y.querySelector(".pb-toc-label"))==null?void 0:Un.textContent)==null?void 0:Ln.trim())??"";return{label:`Section actions: ${Xe}`,anchor:y,items:[We("pb-toc-jump","Jump to section",()=>wn(qe)),We("pb-toc-copy","Copy section name",()=>{tn(Xe)})]}}const U=l.closest(".pb-step-row[data-check-key]");if(U){const qe=U.dataset.checkKey??"",Xe=U.classList.contains("is-done"),Ke=((Ce=(da=U.querySelector(".pb-step-main strong"))==null?void 0:da.textContent)==null?void 0:Ce.trim())??"",De=((un=(Ve=U.querySelector(".pb-step-meta"))==null?void 0:Ve.textContent)==null?void 0:un.replace(/\s+/g," ").trim())??"",dn=((yn=(xn=U.querySelector(".pb-step-no"))==null?void 0:xn.textContent)==null?void 0:yn.trim())??"",ma=`${dn?`${dn}. `:""}${Ke}${De?` · ${De}`:""}`.trim();return{label:`Step actions: ${Ke}`,anchor:U,items:[We("pb-step-toggle",Xe?"Mark not done":"Mark done",()=>fe.current(qe)),We("pb-step-copy","Copy step text",()=>{tn(ma)})]}}const re=l.closest(".pb-shop-row[data-check-key]");if(re){const qe=re.dataset.checkKey??"",Xe=re.classList.contains("is-done"),Ke=((cn=(kn=re.querySelector(".pb-shop-name"))==null?void 0:kn.textContent)==null?void 0:cn.trim())??"",De=((On=(Nn=re.querySelector(".pb-shop-qty"))==null?void 0:Nn.textContent)==null?void 0:On.trim())??"",dn=((lt=(rt=re.querySelector(".pb-shop-where"))==null?void 0:rt.textContent)==null?void 0:lt.replace(/\s+/g," ").trim())??"",ma=`${Ke}${De?` ${De}`:""}${dn?` — ${dn}`:""}`.trim();return{label:`Shopping item actions: ${Ke}`,anchor:re,items:[We("pb-shop-toggle",Xe?"Mark not done":"Mark done",()=>Be.current(qe)),We("pb-shop-copy","Copy shopping item",()=>{tn(ma)})]}}const me=l.closest(".pb-full-claim");if(me&&me.closest(".plan-source-item")){const qe=me.closest(".plan-source-item"),Xe=((ct=(pt=qe==null?void 0:qe.querySelector(".plan-source-item-title"))==null?void 0:pt.textContent)==null?void 0:ct.trim())??"Source",Ke=(me.innerText||me.textContent||"").replace(/[ \t]+/g," ").trim(),De=me.querySelector("a[href]"),dn=[We("pb-claim-copy-text","Copy source text",()=>{tn(Ke)}),We("pb-claim-copy-title","Copy item name",()=>{tn(Xe)})];return De!=null&&De.href&&dn.push(We("pb-claim-copy-link","Copy link",()=>{tn(De.href)})),{label:`Source actions: ${Xe}`,anchor:me,items:dn}}const Se=l.closest(".plan-source-item");if(Se){const qe=((mt=(dt=Se.querySelector(".plan-source-item-title"))==null?void 0:dt.textContent)==null?void 0:mt.trim())??"Source",Xe=(Se.innerText||Se.textContent||"").replace(/[ \t]+/g," ").trim(),Ke=Se.querySelector("a[href]"),De=[We("pb-source-copy-name","Copy item name",()=>{tn(qe)}),We("pb-source-copy-text","Copy source text",()=>{tn(Xe)})];return Ke!=null&&Ke.href&&De.push(We("pb-source-copy-link","Copy link",()=>{tn(Ke.href)})),{label:`Source actions: ${qe}`,anchor:Se,items:De}}const an=l.closest(".plan-slot, .pb-compact-slot");if(an){const qe=an.dataset.creatureName??"",Xe=an.dataset.fusionName??"",Ke=an.dataset.creatureId??"",De=[];return qe&&De.push(We("pb-slot-copy-creature","Copy creature name",()=>{tn(qe)})),Xe&&De.push(We("pb-slot-copy-fusion","Copy fusion name",()=>{tn(Xe)})),Ke&&De.push(We("pb-slot-open-codex","Open in Codex",()=>t(`/codex?entry=${encodeURIComponent(Ke)}`))),De.length===0?null:{label:"Party card actions",anchor:an,items:De}}return null});if(!a||!K||!ve||!Ye||!Te)return e.jsx("div",{className:"playbook-page pb-missing",children:e.jsx("div",{className:"pb-missing-wrap",children:e.jsx(kt,{icon:e.jsx(Kn,{size:20}),title:"Build not found",line:"Build not in Saved builds.",embers:!1,actions:e.jsxs(Qt,{to:"/builds",className:"btn btn-primary",children:[e.jsx(So,{size:15,"aria-hidden":"true"})," Back to builds"]})})})});K.origin;const Le=Te.pageCount,fn=Te.pages,Qa=Q?fn.findIndex(l=>l.key===Q):0,nn=Qa>=0?Qa:0,jn=fn[nn]??null,Ss=T?fn.map((l,y)=>({pg:l,pi:y})):jn?[{pg:jn,pi:nn}]:[],Mn=l=>{const y=Math.max(0,Math.min(fn.length-1,l)),U=fn[y];U&&F(U.key)},Rn=new Set(He),zs=l=>{var y,U;return l==="summary"||l==="overview"?!Rn.has("summary")&&!Rn.has("overview")?0:((y=Te.toc.find(re=>re.sectionId==="cover"))==null?void 0:y.pageCount)??0:((U=Te.toc.find(re=>re.sectionId===l))==null?void 0:U.pageCount)??0},ca=q.detail.sources,Is=[...He.map(l=>vt.find(y=>y.id===l)).filter(l=>!!l),...vt.filter(l=>!Rn.has(l.id))],Cs=["playbook-page",q.pageSize==="letter"?"pb-letter":"pb-a4",q.margins==="narrow"?"pb-narrow":"pb-margins-standard",q.colorMode==="ink"?"pb-ink":"pb-color",q.detail.printTicks?"is-print-ticks":""].filter(Boolean).join(" "),Ts={"--pb-paper-w":q.pageSize==="letter"?"8.5in":"210mm","--pb-paper-h":q.pageSize==="letter"?"11in":"297mm","--pb-pad-x":q.margins==="narrow"?"9mm":"12mm","--pb-pad-y":q.margins==="narrow"?"9mm":"12mm","--pb-toolbar-h":`${f}px`,"--pb-pager-h":`${b}px`},En=q.pageSize==="letter"?"Letter":"A4",Za=()=>{var l;if(g(!1),z){(l=be.current)==null||l.scrollTo({top:0,behavior:"smooth"});return}N(!0)},Ps=l=>{const y=fn[l];g(!1),N(!1),y&&(Mn(l),y.key===Q&&window.requestAnimationFrame(()=>ra()))},et=e.jsxs("section",{className:"pb-options-progress","aria-label":"Checklist progress",children:[e.jsxs("div",{className:"pb-progress-overall","aria-label":`Overall progress ${en.pct}%`,children:[e.jsx("span",{className:"pb-progress-track","aria-hidden":"true",children:e.jsx("span",{className:"pb-progress-fill",style:{width:`${en.pct}%`}})}),e.jsxs("span",{className:"pb-progress-pct",children:[en.pct,"%"]})]}),e.jsxs("div",{className:"pb-progress-counts",children:[e.jsxs("span",{children:[e.jsx("strong",{children:en.doneSteps}),"/",en.totalSteps," steps"]}),e.jsxs("span",{children:[e.jsx("strong",{children:en.doneShop}),"/",en.totalShop," shopping"]})]}),e.jsxs("div",{className:"pb-progress-actions",children:[e.jsxs("button",{type:"button",className:"btn btn-sm pb-next-btn",onClick:fs,disabled:!ln,"aria-label":ln?`Next unchecked — ${ln.label}`:"Next unchecked — all checklist items are checked",children:[e.jsx(No,{size:12,"aria-hidden":"true"})," Next unchecked"]}),_?e.jsxs("div",{className:"pb-reset-confirm",children:[e.jsx("span",{children:"Reset check-offs?"}),e.jsx("button",{type:"button",className:"btn btn-sm btn-danger",onClick:ys,children:"Reset"}),e.jsx("button",{type:"button",className:"btn btn-sm btn-ghost",onClick:()=>w(!1),children:"Cancel"})]}):e.jsxs("button",{type:"button",className:"btn btn-sm btn-ghost",onClick:()=>w(!0),disabled:d.steps.length===0&&d.shop.length===0,children:[e.jsx(Ia,{size:12,"aria-hidden":"true"})," Reset"]})]}),x&&e.jsx("button",{type:"button",className:"btn btn-sm pb-undo-btn",onClick:Ya,children:"Undo reset"})]}),nt=e.jsxs("details",{className:"pb-opt-group",children:[e.jsxs("summary",{className:"pb-opt-summary",children:[e.jsx("span",{className:"pb-opt-label",children:"Paper & print"}),e.jsxs("span",{className:"pb-opt-summary-meta",children:[En," · ",q.margins==="narrow"?"9 mm":"12 mm"]}),e.jsx(vn,{size:12,className:"pb-opt-chevron","aria-hidden":"true"})]}),e.jsxs("div",{className:"pb-opt-body",children:[e.jsxs("div",{className:"pb-opt-row",children:[e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Page size"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:q.pageSize,onChange:l=>Qe({pageSize:l.target.value}),"aria-label":"Page size",children:[e.jsx("option",{value:"a4",children:"A4 (210 × 297 mm)"}),e.jsx("option",{value:"letter",children:"US Letter (8.5 × 11 in)"})]})]}),e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Margins"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:q.margins,onChange:l=>Qe({margins:l.target.value}),"aria-label":"Page margins",children:[e.jsx("option",{value:"standard",children:"Standard · 12 mm"}),e.jsx("option",{value:"narrow",children:"Narrow · 9 mm"})]})]})]}),e.jsxs("div",{className:"pb-opt-row",children:[e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Style"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:q.colorMode,onChange:l=>Qe({colorMode:l.target.value}),"aria-label":"Print colour style",children:[e.jsx("option",{value:"color",children:"Colour paper"}),e.jsx("option",{value:"ink",children:"Ink-friendly"})]})]}),e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Assumptions"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:q.assumptions,onChange:l=>Qe({assumptions:l.target.value}),"aria-label":"Assumption depth",children:[e.jsx("option",{value:"summary",children:"Summary"}),e.jsx("option",{value:"full",children:"Full appendix"}),e.jsx("option",{value:"none",children:"None"})]})]})]}),e.jsxs("label",{className:"pb-opt-check",children:[e.jsx("input",{type:"checkbox",checked:q.detail.printTicks,onChange:l=>Qe(y=>({...y,detail:{...y.detail,printTicks:l.target.checked}}))}),e.jsx("span",{children:"Print current ticks"}),e.jsx("span",{className:"sr-only",children:" — printed boxes stay blank by default; enable to print current ticks."})]}),e.jsxs("label",{className:"pb-opt-check",children:[e.jsx("input",{type:"checkbox",checked:q.hideCompleted,onChange:l=>Qe({hideCompleted:l.target.checked})}),e.jsx("span",{children:"Hide completed rows"})]})]})]}),at=e.jsxs("details",{className:"pb-opt-group",children:[e.jsxs("summary",{className:"pb-opt-summary",children:[e.jsx("span",{className:"pb-opt-label",children:"Detail levels"}),e.jsxs("span",{className:"pb-opt-summary-meta",children:[q.detail.slots==="compact"?"Compact slots":"Full slots"," · ",q.detail.sources==="off"?"No sources":q.detail.sources==="index"?"Index (capped)":"Full sources"]}),e.jsx(vn,{size:12,className:"pb-opt-chevron","aria-hidden":"true"})]}),e.jsxs("div",{className:"pb-opt-body",children:[e.jsxs("div",{className:"pb-opt-row",children:[e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Slots"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:q.detail.slots,onChange:l=>Qe(y=>({...y,detail:{...y.detail,slots:l.target.value}})),"aria-label":"Slot detail",children:[e.jsx("option",{value:"compact",children:"Compact cards"}),e.jsx("option",{value:"full",children:"Full slot pages"})]})]}),e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Sources"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:q.detail.sources,onChange:l=>Qe(y=>({...y,detail:{...y.detail,sources:l.target.value}})),"aria-label":"Sources mode",children:[e.jsx("option",{value:"off",children:"Off"}),e.jsx("option",{value:"index",children:"Index (citation numbers)"}),e.jsx("option",{value:"full",children:"Full claim cards"})]})]})]}),e.jsxs("div",{className:"pb-opt-row",children:[e.jsxs("label",{className:"pb-opt-field",children:[e.jsx("span",{children:"Coverage"}),e.jsxs("select",{className:"obs-field obs-field-sm",value:q.detail.coverage,onChange:l=>Qe(y=>({...y,detail:{...y.detail,coverage:l.target.value}})),"aria-label":"Coverage detail",children:[e.jsx("option",{value:"brief",children:"Brief"}),e.jsx("option",{value:"full",children:"Full"})]})]}),e.jsxs("label",{className:"pb-opt-check pb-opt-check-inline",children:[e.jsx("input",{type:"checkbox",checked:q.detail.turnLog,onChange:l=>Qe(y=>({...y,detail:{...y.detail,turnLog:l.target.checked}}))}),e.jsx("span",{children:"Turn log appendix"})]})]})]})]}),tt=e.jsxs("details",{className:"pb-opt-group pb-sections-group",children:[e.jsxs("summary",{className:"pb-opt-summary",children:[e.jsx("span",{className:"pb-opt-label",children:"Sections & order"}),e.jsxs("span",{className:"pb-opt-summary-meta",children:[He.length," on · ",Le,"p"]}),e.jsx(vn,{size:12,className:"pb-opt-chevron","aria-hidden":"true"})]}),e.jsxs("div",{className:"pb-opt-body",children:[e.jsx("div",{className:"pb-options-list",role:"group","aria-label":"Sections to include",children:Is.map(l=>{const y=Rn.has(l.id),U=zs(l.id),re=y&&U===0,me=l.id==="commentary"&&!ie,Se=He.indexOf(l.id),an=me?"No author commentary on this build.":l.hint;return e.jsxs("div",{className:`pb-option${y?" is-on":""}${me?" is-unavailable":""}`,children:[e.jsx("input",{id:`pb-sec-${l.id}`,type:"checkbox",checked:y,disabled:me,"aria-label":`Include ${l.label}`,"aria-describedby":`pb-sec-hint-${l.id}`,onChange:()=>xs(l.id)}),e.jsx("label",{className:"pb-option-text",htmlFor:`pb-sec-${l.id}`,children:e.jsx("strong",{children:l.label})}),e.jsx("span",{id:`pb-sec-hint-${l.id}`,className:"sr-only",children:an}),y&&!me&&e.jsxs("span",{className:"pb-option-order",children:[e.jsx("button",{type:"button",className:"pb-order-btn","aria-label":`Move ${l.label} up`,disabled:Se<=0,onClick:()=>Ka(l.id,-1),children:e.jsx(zo,{size:11,"aria-hidden":"true"})}),e.jsx("button",{type:"button",className:"pb-order-btn","aria-label":`Move ${l.label} down`,disabled:Se<0||Se>=He.length-1,onClick:()=>Ka(l.id,1),children:e.jsx(Io,{size:11,"aria-hidden":"true"})})]}),me?e.jsx("span",{className:"pb-option-pages is-empty",children:"off"}):y?e.jsx("span",{className:`pb-option-pages${re?" is-empty":""}`,children:re?l.id==="sources"&&ca==="off"?"off":"empty":`${U}p`}):null]},l.id)})}),e.jsxs("p",{className:"pb-opt-hint",children:["Sources: ",ca==="off"?"off":ca==="index"?"citation index (capped)":"full claim cards","."]})]})]}),st=e.jsxs("details",{className:"pb-opt-group",children:[e.jsxs("summary",{className:"pb-opt-summary",children:[e.jsx("span",{className:"pb-opt-label",children:"Defaults"}),e.jsx("span",{className:"pb-opt-summary-meta",children:c.isOverride?"Build override":"Global default"}),e.jsx(vn,{size:12,className:"pb-opt-chevron","aria-hidden":"true"})]}),e.jsx("div",{className:"pb-opt-body",children:e.jsxs("div",{className:"pb-options-actions",children:[e.jsxs("button",{type:"button",className:"btn btn-sm",onClick:Wa,disabled:!c.isOverride,"aria-label":"Clear override — clear this build’s override and use the global default",children:[e.jsx(Ia,{size:13,"aria-hidden":"true"})," Clear override"]}),e.jsx("span",{className:"pb-options-state",children:c.isOverride?"Build override active.":"Follows Settings › Playbook."})]})})]}),ot=e.jsxs("div",{className:"pb-rail-head-meta",children:[c.isOverride?e.jsxs("span",{className:"pb-override-chip","data-testid":"pb-override-chip",children:["Build override",e.jsx("button",{type:"button",className:"pb-override-clear",onClick:Wa,"aria-label":"Clear build override and use the global default",children:"Clear"})]}):e.jsx("span",{className:"pb-default-chip",children:"Global default"}),e.jsxs("button",{type:"button",className:"pb-settings-link",onClick:()=>t("/settings?section=playbook"),"data-testid":"pb-settings-link",children:["Settings › Playbook ",e.jsx(Zt,{size:11,"aria-hidden":"true"})]})]}),Bs=e.jsxs("div",{className:"pb-rail-head",children:[e.jsxs("div",{className:"pb-rail-head-top",children:[e.jsx("span",{className:"pb-options-eyebrow",children:"Sheet options"}),e.jsxs("span",{className:"pb-options-size","data-testid":"pb-page-count",children:[Le," ",En," page",Le===1?"":"s"]})]}),ot]}),As=e.jsxs("section",{className:"pb-sheet-presets","aria-label":"Playbook preset","data-testid":"pb-sheet-presets",children:[e.jsxs("div",{className:"pb-sheet-presets-head",children:[e.jsx("span",{className:"pb-opt-label",children:"Preset"}),e.jsx("span",{className:"pb-opt-summary-meta",children:q.preset==="compact"?"Field guide":"Complete reference"})]}),e.jsxs("div",{className:"pb-preset-chips pb-preset-chips-sheet","data-preset":q.preset,role:"group","aria-label":"Playbook preset",children:[e.jsx("span",{className:"pb-preset-glider","aria-hidden":"true"}),e.jsxs("button",{type:"button",className:`pb-preset-chip${q.preset==="compact"?" is-active":""}`,"aria-pressed":q.preset==="compact",onClick:()=>An("compact"),"data-testid":"pb-sheet-preset-compact",children:["Compact · ",Te.compactCount,e.jsxs("span",{className:"pb-preset-pages",children:[" page",Te.compactCount===1?"":"s"]})]}),e.jsxs("button",{type:"button",className:`pb-preset-chip${q.preset==="full"?" is-active":""}`,"aria-pressed":q.preset==="full",onClick:()=>An("full"),"data-testid":"pb-sheet-preset-full",children:["Full · ",Te.fullCount,e.jsxs("span",{className:"pb-preset-pages",children:[" page",Te.fullCount===1?"":"s"]})]})]})]}),Ms=e.jsxs("section",{className:"pb-jump-group","aria-label":"Jump to section","data-testid":"pb-jump-group",children:[e.jsxs("div",{className:"pb-jump-head",children:[e.jsx("span",{className:"pb-opt-label",children:"Jump to section"}),e.jsxs("span",{className:"pb-jump-meta",children:["Page ",nn+1," / ",Le]})]}),e.jsx("div",{className:"pb-jump-list","data-testid":"pb-jump-list",children:Te.toc.map(l=>{const y=Math.max(0,Math.min(Le-1,l.page-1)),U=y===nn;return e.jsxs("button",{type:"button",className:`pb-jump-item${U?" is-active":""}`,"aria-current":U?"page":void 0,onClick:()=>Ps(y),"data-testid":"pb-jump-item",children:[e.jsx("span",{className:"pb-jump-label",children:l.label}),e.jsxs("span",{className:"pb-jump-page",children:["p. ",l.page]})]},`${l.sectionId}-${l.page}`)})})]}),it=e.jsx("p",{className:"pb-options-note",children:"Live preview · check-offs stay on this device."}),Rs=e.jsxs("aside",{className:"pb-rail",id:"pb-options-rail","aria-label":"Playbook sheet options",ref:be,children:[e.jsxs("div",{className:"pb-rail-pinned",children:[Bs,et]}),nt,at,tt,st,it]}),Es=e.jsx("div",{className:"pb-inline-options",children:e.jsxs("button",{type:"button",className:"pb-inline-options-summary","aria-expanded":E,"aria-haspopup":"dialog",onClick:()=>N(!0),"data-testid":"pb-inline-options-toggle",children:[e.jsxs("span",{className:"pb-inline-options-title",children:[e.jsx(Dn,{size:13,"aria-hidden":"true"})," Options"]}),e.jsxs("span",{className:"pb-inline-options-meta",children:[He.length," on · ",Le," page",Le===1?"":"s"]}),e.jsx(vn,{size:13,className:"pb-inline-options-chevron","aria-hidden":"true"})]})}),Us=!z&&E?e.jsx("div",{className:"pb-options-sheet-layer",role:"presentation",onPointerDown:l=>{l.target===l.currentTarget&&N(!1)},children:e.jsxs("section",{className:"pb-options-sheet",role:"dialog","aria-modal":"true","aria-label":"Playbook sheet options","data-testid":"pb-options-sheet",children:[e.jsxs("header",{className:"pb-options-sheet-head",children:[e.jsxs("span",{className:"pb-options-sheet-title",children:[e.jsx(Dn,{size:13,"aria-hidden":"true"})," Sheet options"]}),e.jsxs("span",{className:"pb-options-size","data-testid":"pb-page-count",children:[Le," ",En," page",Le===1?"":"s"]}),e.jsx("button",{type:"button",className:"btn btn-sm btn-ghost pb-options-sheet-close",onClick:()=>N(!1),"aria-label":"Close options",children:e.jsx(ho,{size:16,"aria-hidden":"true"})})]}),e.jsxs("div",{className:"pb-options-sheet-body",children:[e.jsx("div",{className:"pb-rail-head pb-rail-head-sheet",children:ot}),As,Ms,et,nt,at,tt,st,it]})]})}):null,Ls=e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary pb-print-btn",onClick:()=>void Va(),disabled:Le===0,"aria-label":`Print / Save PDF — Print ${Le} page${Le===1?"":"s"} (${En})`,children:[e.jsx(Ct,{size:14,"aria-hidden":"true"})," ",e.jsx("span",{className:"pb-print-label",children:"Print / Save PDF"})]}),Os=e.jsxs("div",{className:"pb-toolbar-actions pb-toolbar-actions-mobile",children:[e.jsxs("button",{type:"button",className:"btn btn-sm pb-mobile-options-btn","aria-haspopup":"dialog","aria-expanded":E,onClick:Za,"data-testid":"pb-inline-options-toggle",children:[e.jsx(Dn,{size:15,"aria-hidden":"true"})," ",e.jsx("span",{children:"Options"})]}),e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary pb-print-btn",onClick:()=>void Va(),disabled:Le===0,"aria-label":"Print / Save PDF",children:[e.jsx(Ct,{size:15,"aria-hidden":"true"})," ",e.jsx("span",{children:"Print / PDF"})]}),e.jsxs("div",{className:"pb-overflow",ref:G,children:[e.jsxs("button",{type:"button",className:`btn btn-sm pb-overflow-toggle${j?" is-open":""}`,"aria-haspopup":"menu","aria-expanded":j,"aria-controls":"pb-mobile-actions-menu",onClick:()=>g(l=>!l),"data-testid":"pb-mobile-menu-toggle",children:[e.jsx(Co,{size:16,"aria-hidden":"true"})," ",e.jsx("span",{children:"More"})]}),j&&e.jsxs("div",{className:"pb-overflow-menu",id:"pb-mobile-actions-menu",role:"menu","aria-label":"Playbook actions","data-testid":"pb-mobile-menu",children:[e.jsxs("button",{type:"button",role:"menuitem",className:"pb-overflow-item",onClick:()=>{g(!1),Xa()},children:[e.jsx(Tt,{size:15,"aria-hidden":"true"}),e.jsxs("span",{className:"pb-overflow-item-text",children:[e.jsx("strong",{children:"Share"}),e.jsx("em",{children:"Copy link or share code"})]})]}),e.jsxs("button",{type:"button",role:"menuitem",className:"pb-overflow-item","aria-haspopup":"dialog",onClick:()=>{g(!1),he(!0)},children:[e.jsx(ga,{size:15,"aria-hidden":"true"}),e.jsxs("span",{className:"pb-overflow-item-text",children:[e.jsx("strong",{children:"Export"}),e.jsx("em",{children:"HTML, Markdown, JSON"})]})]}),e.jsx("div",{className:"pb-overflow-sep",role:"separator"}),e.jsxs("div",{className:`pb-overflow-snapshot${pn?" is-stale":""}`,"data-testid":"pb-mobile-snapshot",children:[e.jsx("span",{className:"pb-snapshot-dot","aria-hidden":"true"}),e.jsx("span",{className:"pb-overflow-snapshot-text",children:B?e.jsxs(e.Fragment,{children:[e.jsx("strong",{children:Rt(B.meta,pn)}),e.jsx("em",{children:pn?"Build or output changed since capture.":`Source: ${fa(B.meta.source)} · frozen for print and export.`})]}):e.jsxs(e.Fragment,{children:[e.jsx("strong",{children:"No snapshot yet"}),e.jsx("em",{children:"Captured on print, share or export."})]})}),pn&&e.jsxs("button",{type:"button",className:"btn btn-sm pb-refresh-snapshot",onClick:Ja,children:[e.jsx(wt,{size:13,"aria-hidden":"true"})," Refresh from build"]})]})]})]})]});return e.jsxs("div",{ref:P,className:Cs,style:Ts,...$s,children:[e.jsx($o,{build:a,extra:e.jsxs("span",{className:"pb-updated-chip pb-toolbar-updated",children:["Updated ",ls(a.updatedAt),e.jsxs("span",{className:"sr-only",children:[" (build updated ",on(a.updatedAt),")"]})]})}),e.jsx("header",{className:"pb-toolbar",ref:Z,children:e.jsxs("div",{className:"pb-toolbar-inner",children:[!A&&e.jsxs("div",{className:"pb-preset-chips","data-preset":q.preset,role:"group","aria-label":"Playbook preset",children:[e.jsx("span",{className:"pb-preset-glider","aria-hidden":"true"}),e.jsxs("button",{type:"button",className:`pb-preset-chip${q.preset==="compact"?" is-active":""}`,"aria-pressed":q.preset==="compact",onClick:()=>An("compact"),"data-testid":"pb-preset-compact",children:["Compact · ",Te.compactCount,e.jsxs("span",{className:"pb-preset-pages",children:[" page",Te.compactCount===1?"":"s"]}),e.jsxs("span",{className:"sr-only",children:[" — ",qn.compact.hint]})]}),e.jsxs("button",{type:"button",className:`pb-preset-chip${q.preset==="full"?" is-active":""}`,"aria-pressed":q.preset==="full",onClick:()=>An("full"),"data-testid":"pb-preset-full",children:["Full · ",Te.fullCount,e.jsxs("span",{className:"pb-preset-pages",children:[" page",Te.fullCount===1?"":"s"]}),e.jsxs("span",{className:"sr-only",children:[" — ",qn.full.hint]})]})]}),A?Os:e.jsxs("div",{className:"pb-toolbar-actions",children:[e.jsx("span",{className:`pb-snapshot-chip${pn?" is-stale":""}`,"data-testid":"pb-snapshot-chip",children:e.jsxs(io,{variant:"dialog",placement:"bottom",plain:!0,triggerClassName:"pb-snapshot-trigger",className:"pb-snapshot-tip",label:B?`Snapshot captured ${Ca(B.meta.capturedAt)} · ${fa(B.meta.source)}`:"Snapshot is captured on print, share or export",content:e.jsx("div",{className:"pb-snapshot-pop",role:"status",children:B?e.jsxs(e.Fragment,{children:[e.jsxs("strong",{children:["Snapshot captured ",Ca(B.meta.capturedAt)]}),e.jsxs("span",{children:["Source: ",fa(B.meta.source)," · frozen metadata for print and export."]}),pn?e.jsxs(e.Fragment,{children:[e.jsx("span",{className:"pb-snapshot-state",children:"Build or output changed since capture."}),e.jsxs("button",{type:"button",className:"btn btn-sm pb-refresh-snapshot",onClick:Ja,children:[e.jsx(wt,{size:12,"aria-hidden":"true"})," Refresh from build"]})]}):null]}):e.jsx("span",{children:"No snapshot yet — captured on print, share or export."})}),children:[e.jsx("span",{className:"pb-snapshot-dot","aria-hidden":"true"}),e.jsx("span",{className:"pb-snapshot-chip-label",children:Rt(B==null?void 0:B.meta,pn)})]})}),e.jsxs("button",{type:"button",className:"btn btn-sm pb-share-btn",onClick:()=>void Xa(),"aria-label":"Share",children:[e.jsx(Tt,{size:14,"aria-hidden":"true"})," ",e.jsx("span",{className:"pb-btn-label",children:"Share"})]}),e.jsxs("button",{type:"button",className:"btn btn-sm pb-export-btn","aria-haspopup":"dialog","aria-expanded":Y,"aria-label":"Export Playbook",onClick:()=>he(!0),children:[e.jsx(ga,{size:14,"aria-hidden":"true"})," ",e.jsx("span",{className:"pb-btn-label",children:"Export"})]}),Ls]})]})}),e.jsxs("div",{className:"pb-layout",children:[!z&&!A&&Es,e.jsxs("main",{className:"pb-main",children:[Le===0?e.jsx("div",{className:"pb-empty",children:e.jsx(kt,{compact:!0,icon:e.jsx(Kn,{size:20}),title:"No sections selected",line:e.jsxs(e.Fragment,{children:["Tick at least one section in ",e.jsx("strong",{children:"Sheet options"})," to build the printable Playbook."]}),actions:e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary",onClick:Za,children:[e.jsx(Dn,{size:13,"aria-hidden":"true"})," Open options"]})})}):e.jsxs(e.Fragment,{children:[e.jsx("div",{className:"pb-pager-anchor",ref:Ee,"aria-hidden":"true"}),e.jsxs("div",{className:"pb-pager",ref:Re,role:"navigation","aria-label":"Playbook pages",children:[e.jsx("span",{className:"pb-pager-progress","aria-hidden":"true",children:e.jsx("span",{style:{width:`${Le>0?(nn+1)/Le*100:0}%`}})}),e.jsxs("div",{className:"pb-pager-buttons",children:[e.jsxs("button",{type:"button",className:"btn btn-sm pb-pager-btn",onClick:()=>Mn(nn-1),disabled:nn<=0,"aria-label":"Previous page",children:[e.jsx(To,{size:14,"aria-hidden":"true"})," Prev"]}),e.jsxs("span",{className:"pb-pager-count","aria-live":"polite",children:[e.jsxs("span",{className:"pb-pager-page",children:["Page ",e.jsx("b",{children:nn+1},nn)," / ",Le]}),e.jsx("span",{className:"pb-pager-section",children:(jn==null?void 0:jn.label)??""})]}),e.jsxs("button",{type:"button",className:"btn btn-sm pb-pager-btn",onClick:()=>Mn(nn+1),disabled:nn>=Le-1,"aria-label":"Next page",children:["Next ",e.jsx(jt,{size:14,"aria-hidden":"true"})]})]}),e.jsxs("label",{className:"pb-pager-jump",children:[e.jsx("span",{children:"Section"}),e.jsxs("select",{className:"obs-field obs-field-sm pb-pager-select","aria-label":"Jump to section",defaultValue:"",onChange:l=>{const y=l.target.value;if(l.target.value="",y==="")return;const U=Number(y);Number.isFinite(U)&&Mn(U)},children:[e.jsx("option",{value:"",children:"Jump to section…"}),Te.toc.map(l=>e.jsxs("option",{value:l.page-1,children:[l.label," (p. ",l.page,")"]},`${l.sectionId}-${l.page}`))]})]}),e.jsxs("span",{className:"pb-pager-meta","data-testid":"pb-pager-meta",children:[Le," page",Le===1?"":"s"," · ",qn[q.preset].label," · ",q.pageSize==="letter"?"US Letter":"A4"]})]}),e.jsx("div",{className:"plan-sheet-wrap",ref:xe,children:Ss.map(({pg:l,pi:y})=>{const U=A&&se.has(l.key),re=l.extraClass?` ${l.extraClass}`:"";return e.jsxs("article",{className:`plan-doc plan-page-sheet pb-sheet pb-page plan-sheet-${l.kind}${re}${l.continued?" is-continued":""}${U?" is-collapsed":""}`,id:l.pageInSection===1?`pb-section-${l.sectionId}`:`pb-page-${l.key}`,"aria-label":`${a.name} — ${l.label} (page ${y+1} of ${Le})`,"data-page-key":l.key,children:[A&&e.jsxs("button",{type:"button",className:"pb-sheet-toggle","aria-expanded":!U,onClick:()=>{J(me=>{const Se=new Set(me);return Se.has(l.key)?Se.delete(l.key):Se.add(l.key),Se})},children:[U?e.jsx(jt,{size:14,"aria-hidden":"true"}):e.jsx(vn,{size:14,"aria-hidden":"true"}),U?"Expand page":"Collapse page"]}),e.jsx("div",{className:"plan-page-body",children:l.blocks}),e.jsxs("footer",{className:"plan-page-foot",children:[e.jsx("span",{className:"plan-page-foot-label",children:l.label}),e.jsx("span",{className:"plan-page-foot-meta",children:a.name}),e.jsxs("span",{className:"plan-page-foot-num",children:["Page ",y+1," / ",Le]})]})]},l.key)})})]}),e.jsx("p",{className:"pb-attribution pb-screen-only",children:"Siralim Atlas · Playbook — unofficial fan-made planner, not affiliated with Thylacine Studios."})]}),z&&Rs]}),Us,e.jsx(ko,{build:(B==null?void 0:B.build)??a,open:ce,onClose:()=>H(!1),onNotice:l=>u(l)}),e.jsx(Nt,{open:Y,onClose:()=>he(!1),title:"Export Playbook",subtitle:"Choose a format to download.",size:"md",children:e.jsxs("div",{className:"pb-export-sheet","data-testid":"pb-export-sheet",children:[e.jsxs("label",{className:"pb-opt-check",children:[e.jsx("input",{type:"checkbox",checked:$e,onChange:l=>Ne(l.target.checked)}),e.jsx("span",{children:"Match current Playbook selection & settings for documents"})]}),e.jsx("div",{className:"pb-export-options",children:hi.map(l=>e.jsxs("div",{className:"pb-export-option","data-export-option":l.id,children:[e.jsxs("div",{className:"pb-export-option-main",children:[e.jsxs("strong",{children:[l.label," ",e.jsx("span",{className:"pb-export-ext",children:l.extension})]}),e.jsx("span",{children:l.description})]}),e.jsxs("div",{className:"pb-export-option-actions",children:[l.id==="markdown"&&e.jsxs("button",{type:"button",className:"btn btn-sm pb-md-preview-btn",onClick:()=>void ks(),children:[e.jsx(Kn,{size:13,"aria-hidden":"true"})," Preview"]}),e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary pb-export-download-btn",onClick:()=>Ns(l.id),"data-export-action":l.id,children:[e.jsx(ga,{size:13,"aria-hidden":"true"})," ",l.actionLabel]})]})]},l.id))}),e.jsx("p",{className:"pb-cov-note",children:"Shared links and exported files never include local check-off progress; printed checkboxes stay blank unless Print current ticks is enabled."})]})}),e.jsx(Nt,{open:ze,onClose:()=>ne(!1),title:"Markdown preview",subtitle:"Copy the Markdown, or download it from the Export sheet.",size:"lg",children:e.jsxs("div",{className:"pb-export-modal",children:[e.jsxs("label",{className:"pb-opt-check",children:[e.jsx("input",{type:"checkbox",checked:$e,onChange:l=>{Ne(l.target.checked),de(la(l.target.checked,(B==null?void 0:B.meta)??pa("markdown")))}}),e.jsx("span",{children:"Match current Playbook selection & settings"})]}),e.jsx("textarea",{className:"input pb-export-textarea",readOnly:!0,rows:16,value:je,"aria-label":"Markdown export",onFocus:l=>l.currentTarget.select()}),e.jsxs("div",{className:"pb-export-actions",children:[e.jsxs("button",{type:"button",className:"btn btn-sm btn-primary",onClick:async()=>{const l=await qi(je);u(l?"Markdown copied.":"Clipboard blocked — select the text and copy it manually.")},children:[e.jsx(Po,{size:13,"aria-hidden":"true"})," Copy Markdown"]}),e.jsx("button",{type:"button",className:"btn btn-sm",onClick:()=>{ne(!1),he(!0)},children:"Back to Export"})]})]})}),p&&e.jsxs("div",{className:"toast pb-toast",role:"status",children:[e.jsx(Oa,{size:14,"aria-hidden":"true"})," ",p,x&&e.jsx("button",{type:"button",className:"pb-toast-undo",onClick:Ya,children:"Undo"})]}),o.menu]})}export{br as PlaybookPage};
