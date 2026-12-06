// Standalone offline directory. Records are stored once; rows and house members render on demand.
(() => {
  const embedded=document.getElementById('directory-data');
  if(!embedded) {
    const notice=document.createElement('p');
    notice.setAttribute('role','alert');
    notice.textContent='This HTML export uses an older template. Download a fresh HTML export from Ward Studio; your completed job does not need to be uploaded again.';
    document.body.prepend(notice);
    return;
  }
  const data=JSON.parse(embedded.textContent);
  const records=data.records, byId=new Map(records.map(r=>[r.recordId,r])), houses=new Map(data.households.map(h=>[h.id,h]));
  const $=id=>document.getElementById(id);
  const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=String(text);return node;};
  const missing=value=>value===undefined || value===null || value==='' ? 'Not read' : String(value);
  const norm=value=>String(value || '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f\u200b-\u200d]/g,'').replace(/[^\p{L}\p{M}\p{N}]/gu,'');
  const fold=value=>norm(value).replace(/ee/g,'i').replace(/oo/g,'u').replace(/aa/g,'a').replace(/w/g,'v').replace(/sh/g,'s').replace(/ph/g,'f');
  const ward=r=>String(r.ward || r.sourceFile?.match(/ward[\s_-]*(?:no[.\s_-]*)?0*(\d+)/i)?.[1] || '');
  const compare=new Intl.Collator('en',{numeric:true,sensitivity:'base'}).compare;
  const names=r=>[r.name,r.nameEnglish,...(r.nameAliases || [])];
  const relatives=r=>[r.relative,r.relativeEnglish,...(r.relativeAliases || [])];
  function score(query,values) {
    if(!query.trim())return 1;
    const q=norm(query),tokens=query.trim().split(/\s+/);
    if(values.some(v=>norm(v)===q))return 100;
    if(tokens.every(t=>values.some(v=>norm(v).includes(norm(t)))))return 80;
    if(tokens.every(t=>values.some(v=>fold(v).includes(fold(t)))))return 60;
    return 0;
  }
  function relation(r,english=false) {
    const role=({पिता:'Father',पति:'Husband',माता:'Mother'})[r.relation] || r.relation;
    const name=english ? missing(r.relativeEnglish || r.relative) : missing(r.relative);
    const male=/^(?:M|Male|पुरुष|पुरूष)$/i.test(r.gender || ''), female=/^(?:F|Female|महिला|स्त्री)$/i.test(r.gender || '');
    const prefix=role==='Husband'?'W/o':role==='Father'?(male?'S/o':female?'D/o':'Child of'):role==='Mother'?'Child of (mother)':'Relative';
    return `${prefix} ${name}`;
  }
  let pageNumber=1,opener;
  function field(label,value) {const p=el('div');p.append(el('span','label',`${label} `),el('b','',missing(value)));return p;}
  function externalFamily(record) {
    const house=houses.get(record.householdId),base=new Set(house?.members || [record.recordId]),connections=new Map();
    for(const id of base) {
      const member=byId.get(id);
      for(const link of member?.links || [])if(link.crossSection && link.status==='Candidate' && !base.has(link.target)) {
        if(!connections.has(link.target))connections.set(link.target,[]);
        connections.get(link.target).push({member,link});
      }
    }
    return connections;
  }
  function memberList(record) {
    const box=el('div','members'),house=houses.get(record.householdId);
    box.append(el('p','subtle','Same printed house/location; family relationships remain provisional.'));
    for(const id of house?.members || []) {
      if(id===record.recordId)continue;
      const member=byId.get(id);if(!member)continue;
      const line=el('div','member'),identity=el('div'),button=el('button','',`${member.name} · ${member.nameEnglish || member.name}`);
      button.type='button';button.dataset.jump=id;
      identity.append(button,el('div','meta-small',`${relation(member,true)} · age ${missing(member.age)} as printed · roll ${missing(member.rollSerial)}`));
      const link=record.links.find(l=>l.target===id);
      if(link)identity.append(el('div','meta-small',`${link.role} · ${link.status} · review required`));
      line.append(identity);box.append(line);
    }
    const external=externalFamily(record);
    if(external.size) {
      box.append(el('h4','','Linked relatives in other mohallas · review required'),el('p','subtle','These records remain in their own address groups. Exact printed relative names suggest a connection; this is not a confirmed family merge.'));
      for(const [id,connections] of external) {
        const member=byId.get(id);if(!member)continue;
        const line=el('div','member linked-relative'),identity=el('div'),button=el('button','',`${member.name} · ${member.nameEnglish || member.name}`);
        button.type='button';button.dataset.jump=id;
        identity.append(button,el('div','meta-small',`${relation(member,true)} · Ward ${missing(ward(member))} · roll ${missing(member.rollSerial)} · house ${missing(member.house)} · ${missing(member.mohalla)}`));
        identity.append(el('div','meta-small',connections.map(({member:via,link})=>`${link.role} candidate via ${via.nameEnglish || via.name}`).join(' · ')));
        line.append(identity);box.append(line);
      }
    }
    return box;
  }
  function householdExpansion(record) {
    const house=houses.get(record.householdId),count=(house?.members.length || 1)-1;
    if(!house)return el('div','no-house','No usable house number/location; house members are not grouped.');
    const external=externalFamily(record).size;
    const details=el('details','house-expander'),summary=el('summary','',`Show house members (${count})${external?` & linked relatives elsewhere (${external})`:''}`);details.append(summary);
    let loaded=false;
    details.addEventListener('toggle',()=>{if(details.open && !loaded){loaded=true;details.append(count || external?memberList(record):el('p','subtle','No other extracted records in this printed house group.'));}});
    return details;
  }
  function row(record,matchedVia) {
    const article=el('article','result-row');article.dataset.person=record.recordId;
    const identity=el('div','identity'),hi=el('div','hi'),en=el('div','en');
    hi.append(el('span','',record.name),el('span','relation',` · ${relation(record)}`));
    en.append(el('span','',record.nameEnglish || record.name),el('span','relation',` · ${relation(record,true)}`));
    identity.append(hi,en);
    if(matchedVia==='relative')identity.append(el('span','badge','Matched via printed relative'));
    const roll=el('div','metadata');roll.append(field('Ward',ward(record)),field('Roll serial',record.rollSerial),field('Voter ID / EPIC',record.epic));
    const address=el('div','metadata');address.append(field('House',record.house),field('Mohalla',record.mohalla),el('span','subtle',record.mohallaEnglish || ''),el('span','subtle',`Age ${missing(record.age)} as printed`));
    const open=el('button','record-button','↗');open.type='button';open.dataset.profile=record.recordId;open.setAttribute('aria-label',`Open details for ${record.nameEnglish || record.name}`);
    article.append(identity,roll,address,open,householdExpansion(record));return article;
  }
  function render() {
    const q=$('search').value,relativeQuery=$('relative-search').value;
    const matches=[];
    for(const record of records) {
      if($('ward').value && ward(record)!==$('ward').value)continue;
      if($('source').value && record.sourceId!==$('source').value)continue;
      if(relativeQuery && !score(relativeQuery,relatives(record)))continue;
      const nameScore=score(q,names(record)),identifier=q.trim() && score(q,[record.rollSerial,record.epic,record.recordId]);
      const relativeScore=$('include-relatives').checked && q.trim() ? score(q,relatives(record)) : 0;
      const rank=Math.max(nameScore,identifier?identifier+10:0,relativeScore?relativeScore*.4:0);
      if(rank)matches.push({record,rank,via:!nameScore && !identifier && relativeScore?'relative':'voter'});
    }
    matches.sort((a,b)=>q.trim() && b.rank-a.rank || compare(ward(a.record),ward(b.record)) || compare(a.record.sourceId || '',b.record.sourceId || '') || compare(a.record.rollSerial || a.record.recordId,b.record.rollSerial || b.record.recordId));
    const grouped=$('view').value==='house';let units=matches;
    if(grouped) {
      const map=new Map();for(const match of matches){const key=match.record.householdId || match.record.recordId;if(!map.has(key))map.set(key,[]);map.get(key).push(match);}units=[...map.values()];
    }
    const size=$('page-size').value==='all' ? Math.max(1,units.length) : Number($('page-size').value);
    const pages=Math.max(1,Math.ceil(units.length/size));pageNumber=Math.min(pageNumber,pages);
    const start=(pageNumber-1)*size,visible=units.slice(start,start+size),container=$('results');container.replaceChildren();
    $('result-head').hidden=grouped || !matches.length;
    for(const unit of visible) {
      if(!grouped){container.append(row(unit.record,unit.via));continue;}
      const first=unit[0].record,group=el('details','house-group');
      group.append(el('summary','',`House ${missing(first.house)} · Ward ${missing(ward(first))} · ${unit.length} matching record${unit.length===1?'':'s'}`));
      let loaded=false;group.addEventListener('toggle',()=>{if(group.open && !loaded){loaded=true;for(const m of unit)group.append(row(m.record,m.via));}});container.append(group);
    }
    const end=Math.min(start+size,units.length),kind=grouped?'house groups':'records';
    $('count').textContent=`Showing ${units.length?start+1:0}–${end} of ${units.length} ${kind}${grouped?` · ${matches.length} matching voters`:''}`;
    $('page-label').textContent=`Page ${pageNumber} of ${pages}`;$('previous').disabled=pageNumber<=1;$('next').disabled=pageNumber>=pages;
    $('empty').hidden=matches.length>0;
  }
  function showProfile(id) {
    const r=byId.get(id);if(!r)return;
    const box=$('profile-content');box.replaceChildren(el('h2','profile-title',r.name),el('div','en',`${r.nameEnglish || r.name} · ${relation(r,true)}`));
    const grid=el('div','profile-grid');
    for(const [label,value] of [['Ward',ward(r)],['Printed roll serial',r.rollSerial],['Voter ID / EPIC',r.epic],['House',r.house],['Mohalla',r.mohalla],['Age as printed',r.age],['Source PDF',r.sourceFile],['PDF page',r.page]])grid.append(field(label,value));
    box.append(grid);
    if(r.links?.length) {box.append(el('h3','','Suggested links · review required'));for(const link of r.links){const other=byId.get(link.target);const p=el('p'),button=el('button','secondary',`${link.role}: ${other?.nameEnglish || other?.name || link.target} (${link.status})`);button.dataset.jump=link.target;p.append(button,el('p','subtle',link.reason));box.append(p);}}
    if(houses.has(r.householdId))box.append(memberList(r));
    const evidence=el('details');evidence.append(el('summary','','Source readings & search alternatives'),el('p','subtle',`Internal record ID: ${r.recordId}. Ward evidence: ${r.wardEvidence || 'Not read'}. ${r.epicEvidence ? `EPIC evidence: ${r.epicEvidence}. ` : ''}Mohalla header: ${r.mohallaPage ? `PDF page ${r.mohallaPage}`:'Not read'}.`),el('p','','Name alternatives: '+(r.nameAliases || []).join(' · ')),el('p','','Relative alternatives: '+(r.relativeAliases || []).join(' · ')),el('p','subtle',r.review),el('pre','',r.raw));
    if(r.contextAliases?.length)evidence.append(el('pre','',JSON.stringify(r.contextAliases,null,2)));box.append(evidence);
    const dialog=$('profile');if(!dialog.open){opener=document.activeElement;dialog.showModal();}
  }
  function option(select,value,label) {const node=el('option','',label);node.value=value;select.append(node);}
  for(const number of [...new Set(records.map(ward).filter(Boolean))].sort(compare))option($('ward'),number,`Ward ${number}`);
  for(const source of data.sources || [])option($('source'),source.id,source.name);
  for(const [index,page] of data.pages.entries())option($('source-page'),String(index),`${page.sourceFile || 'PDF'} · page ${page.page} · ${page.records} parsed records`);
  $('source-page').addEventListener('change',()=>{const p=data.pages[Number($('source-page').value)];$('page-text').textContent=p ? `${p.warning || ''}\n\n${p.text}` : '';});
  $('source-page').dispatchEvent(new Event('change'));
  for(const id of ['search','relative-search'])$(id).addEventListener('input',()=>{pageNumber=1;render();});
  for(const id of ['ward','source','include-relatives','view','page-size'])$(id).addEventListener('change',()=>{pageNumber=1;render();});
  $('previous').addEventListener('click',()=>{pageNumber--;render();});$('next').addEventListener('click',()=>{pageNumber++;render();});
  $('clear-search').addEventListener('click',()=>{$('search').value='';$('relative-search').value='';pageNumber=1;render();$('search').focus();});
  document.addEventListener('click',event=>{const jump=event.target.closest('[data-jump]'),open=event.target.closest('[data-profile]');if(jump)showProfile(jump.dataset.jump);else if(open)showProfile(open.dataset.profile);});
  $('close-profile').addEventListener('click',()=>$('profile').close());$('profile').addEventListener('close',()=>{if(opener?.isConnected)opener.focus();});
  render();
})();
